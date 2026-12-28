// Runs the real server against a database loaded with db/schema.sql.
// Set DB_* environment variables first. The test creates its own users.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { after, before, test } = require("node:test");

const PORT = 3099;
const BASE = `http://127.0.0.1:${PORT}`;
const suffix = Date.now().toString(36);
const password = "Secret#123";
let server;

async function call(path, body) {
  const response = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

const signup = (username, user_type) =>
  call("/signup", { fullname: "Test User", username, password, mobile: "0512345678", user_type });

before(async () => {
  server = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 50; i += 1) {
    try {
      await fetch(`${BASE}/api/config`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error("The server did not start");
});

after(() => server.kill());

test("signup and login", async () => {
  const username = `c_${suffix}`;
  assert.equal((await signup(username, "Customer")).data.success, true);
  assert.match((await signup(username, "Customer")).data.message, /already exists/);

  const login = await call("/login", { username, password });
  assert.equal(login.data.user_type, "Customer");
  assert.equal(login.data.password, undefined);
  assert.match((await call("/login", { username, password: "wrong" })).data.message, /Wrong/);
});

test("a truck owner can post an ad and see it in the listings", async () => {
  const username = `o_${suffix}`;
  await signup(username, "Truck owner");
  const { user_id } = (await call("/login", { username, password })).data;
  const ad = {
    user_id,
    truck_type: "Box Truck",
    truck_id: `T-${suffix}`,
    length: 6, width: 2, height: 2,
    max_volume: 24, max_weight: 5000,
    current_used_volume: 4, current_used_weight: 1000,
    accepted_goods: ["food"],
    price: 500,
    pickup_location: "Jeddah",
    dropoff_location: "Riyadh",
    district: "Al Safa",
    final_request_date: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10),
    truck_details: {
      accepted_categories: [{ category: "food", subcategories: ["Dairy"] }],
      current_cargo: [],
      capabilities: { compartments: 1, equipment_notes: "" },
    },
  };

  const overloaded = await call("/postAd", { ...ad, current_used_weight: 6000 });
  assert.equal(overloaded.data.success, false);

  assert.equal((await call("/postAd", ad)).data.success, true);
  const listings = JSON.stringify((await call("/getAds")).data);
  assert.ok(listings.includes(ad.truck_id));
});
