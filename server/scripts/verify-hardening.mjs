// Automated security & reliability verification suite for StadiumPro
// Run: node server/scripts/verify-hardening.mjs

const API = process.env.API_URL || "http://localhost:5000/api";
const WEB = process.env.WEB_URL || "http://localhost:3000";

let passed = 0;
let failed = 0;

function assert(cond, label, detail = "") {
  if (cond) {
    passed++;
    console.log(`✅ PASS: ${label}`);
  } else {
    failed++;
    console.error(`❌ FAIL: ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function req(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json, headers: res.headers };
}

async function login(email, password) {
  const res = await req(`${API}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.99.0.1" },
    body: JSON.stringify({ email, password }),
  });
  return res;
}

async function main() {
  console.log("=== StadiumPro Production Hardening Automated Test Suite ===\n");

  // 1. Health check
  const health = await req(`${API}/health`);
  assert(health.status === 200 && health.json?.db === "up" && health.json?.redis === "up", "API /health (DB + Redis up)");

  // 2. Get a valid field for future test date
  const stadiums = await req(`${API}/stadiums`);
  const fieldId = stadiums.json?.[0]?.fields?.[0]?.id;
  assert(Boolean(fieldId), "Fetched active field for tests", `fieldId=${fieldId}`);

  // Use a far future date so we never touch real bookings or past-slot guard
  const testDate = "2027-06-15";

  // 3. Create guest booking -> returns accessToken & hides mock payment
  const createRes = await req(`${API}/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.99.0.2" },
    body: JSON.stringify({
      fieldId,
      date: testDate,
      startTime: "09:00",
      clientId: "test_client_owner",
    }),
  });
  assert(createRes.status === 201 && Boolean(createRes.json?.id) && Boolean(createRes.json?.accessToken), "Create booking returns guest accessToken");
  assert(createRes.json?.allowMockPayment === false, "ALLOW_MOCK_PAYMENT is disabled in production");
  assert(!createRes.json?.addons?.guestToken, "guestToken is stripped from booking.addons response");

  const bookingId = createRes.json.id;
  const bookingCode = createRes.json.bookingCode;
  const accessToken = createRes.json.accessToken;

  // 4. Booking ownership protection (stranger gets 403)
  const strangerGet = await req(`${API}/bookings/${bookingId}`);
  assert(strangerGet.status === 403, "Stranger GET /bookings/:id blocked with 403", `got ${strangerGet.status}`);

  const strangerVoucher = await req(`${API}/bookings/${bookingId}/apply-voucher`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "STADIUM30" }),
  });
  assert(strangerVoucher.status === 403, "Stranger apply-voucher blocked with 403", `got ${strangerVoucher.status}`);

  const strangerCancel = await req(`${API}/bookings/${bookingId}/cancel`, { method: "POST" });
  assert(strangerCancel.status === 403, "Stranger cancel blocked with 403", `got ${strangerCancel.status}`);

  const strangerPayos = await req(`${API}/bookings/${bookingId}/payos-link`, { method: "POST" });
  assert(strangerPayos.status === 403, "Stranger payos-link blocked with 403", `got ${strangerPayos.status}`);

  // 5. Owner with x-booking-token gets 200
  const ownerGet = await req(`${API}/bookings/${bookingId}`, {
    headers: { "x-booking-token": accessToken },
  });
  assert(ownerGet.status === 200 && ownerGet.json?.bookingCode === bookingCode, "Authorized x-booking-token GET /bookings/:id succeeds");

  // 6. Guest code lookup strips qrCheckInToken & marks restrictedView
  const guestLookup = await req(`${API}/bookings/my?code=${bookingCode}`, {
    headers: { "X-Forwarded-For": "10.99.0.3" },
  });
  assert(
    guestLookup.status === 200 &&
      guestLookup.json?.bookings?.[0]?.restrictedView === true &&
      guestLookup.json?.bookings?.[0]?.qrCheckInToken === null,
    "Unauthenticated ?code= lookup hides qrCheckInToken & sets restrictedView"
  );

  // 7. Mock confirm-payment blocked in production even with valid booking token
  const mockPay = await req(`${API}/bookings/${bookingId}/confirm-payment`, {
    method: "POST",
    headers: { "x-booking-token": accessToken },
  });
  assert(mockPay.status === 403, "Simulated confirm-payment blocked with 403 in production", `got ${mockPay.status}`);

  // 8. Double-booking same slot rejected with 409
  const dupRes = await req(`${API}/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.99.0.4" },
    body: JSON.stringify({ fieldId, date: testDate, startTime: "09:00" }),
  });
  assert(dupRes.status === 409, "Double-booking active slot rejected with 409", `got ${dupRes.status}`);

  // Clean up first booking via owner cancel
  const cancelRes = await req(`${API}/bookings/${bookingId}/cancel`, {
    method: "POST",
    headers: { "x-booking-token": accessToken },
  });
  assert(cancelRes.status === 200 && cancelRes.json?.status === "CANCELLED", "Owner cancels PENDING booking cleanly");

  // 9. Admin login + Manual walk-in & Maintenance block + Settlements
  const adminLogin = await login("admin@stadiumpro.vn", "Admin@123");
  assert(adminLogin.status === 200 && Boolean(adminLogin.json?.token), "Admin login succeeds");
  const adminToken = adminLogin.json?.token;

  if (adminToken) {
    const walkIn = await req(`${API}/admin/manual-bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        fieldId,
        date: testDate,
        startTime: "10:30",
        mode: "WALK_IN",
        customerName: "Khach Test Quầy",
        customerPhone: "0900111222",
      }),
    });
    assert(walkIn.status === 201 && walkIn.json?.booking?.paymentMethod === "WALK_IN", "Manual WALK_IN booking created");

    const maint = await req(`${API}/admin/manual-bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        fieldId,
        date: testDate,
        startTime: "14:00",
        mode: "MAINTENANCE",
        note: "Bảo trì đèn LED test",
      }),
    });
    assert(maint.status === 201 && maint.json?.booking?.finalPrice === 0, "Maintenance slot block created (0đ)");

    const sched = await req(`${API}/admin/schedule?date=${testDate}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const row = sched.json?.rows?.find((r) => r.fieldId === fieldId);
    const walkCell = row?.slots?.find((s) => s.startTime === "10:30");
    const maintCell = row?.slots?.find((s) => s.startTime === "14:00");
    assert(walkCell?.state === "BOOKED" && walkCell?.source === "WALK_IN", "Schedule reflects WALK_IN booking");
    assert(maintCell?.state === "MAINTENANCE", "Schedule reflects MAINTENANCE block");

    // Settlements API
    const settle = await req(`${API}/admin/settlements`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(
      settle.status === 200 &&
        typeof settle.json?.summary?.totalOnlineGross === "number" &&
        Array.isArray(settle.json?.owners) &&
        Array.isArray(settle.json?.payments),
      "GET /api/admin/settlements returns ledger & Payment log"
    );

    // Cancel our 2 manual test bookings so schedule stays clean
    if (walkIn.json?.booking?.id) {
      await req(`${API}/admin/bookings/${walkIn.json.booking.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: "CANCELLED" }),
      });
    }
    if (maint.json?.booking?.id) {
      await req(`${API}/admin/bookings/${maint.json.booking.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: "CANCELLED" }),
      });
    }
  }

  // 10. Forgot password generic response
  const forgot = await req(`${API}/auth/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.99.0.5" },
    body: JSON.stringify({ email: "khongtontai@example.com" }),
  });
  assert(forgot.status === 200, "POST /api/auth/forgot-password responds safely without leaking user existence");

  // 11. Rate limiting triggers 429 after 15 auth attempts from same test IP
  let hit429 = false;
  for (let i = 0; i < 17; i++) {
    const r = await req(`${API}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.99.99.99" },
      body: JSON.stringify({ email: "spam@test.local", password: "wrongpassword" }),
    });
    if (r.status === 429) {
      hit429 = true;
      break;
    }
  }
  assert(hit429, "Auth rate limiter triggers 429 Too Many Requests");

  // 12. SEO routes on frontend
  const robots = await req(`${WEB}/robots.txt`);
  const sitemap = await req(`${WEB}/sitemap.xml`);
  assert(robots.status === 200 && String(robots.json).includes("Sitemap:"), "SEO /robots.txt returns 200");
  assert(sitemap.status === 200 && String(sitemap.json).includes("<urlset"), "SEO /sitemap.xml returns 200");

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Test runner crashed:", err);
  process.exit(1);
});
