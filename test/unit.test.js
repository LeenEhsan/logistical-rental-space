const assert = require("node:assert/strict");
const { test } = require("node:test");
const { promisify } = require("node:util");

const passwords = require("../lib/passwords");
const {
  validateSignup,
  lrsCargoError,
  lrsValidateTruckPayload,
} = require("../lib/validation");

const hashPassword = promisify(passwords.hashPassword);
const verifyPassword = promisify(passwords.verifyPassword);

test("passwords are salted and verified", async () => {
  const first = await hashPassword("Secret#123");
  const second = await hashPassword("Secret#123");
  assert.notEqual(first, second);
  assert.equal(await verifyPassword("Secret#123", first), true);
  assert.equal(await verifyPassword("wrong", first), false);
  assert.equal(await verifyPassword("Secret#123", "Secret#123"), false);
});

test("signup accepts valid details", () => {
  assert.equal(
    validateSignup("Leen A", "leen_1", "Secret#123", "0512345678", "Customer"),
    null,
  );
});

for (const [name, args, message] of [
  ["short name", ["Le", "leen_1", "Secret#123", "0512345678", "Customer"], /Full name/],
  ["username that starts with a number", ["Leen", "1leen", "Secret#123", "0512345678", "Customer"], /Username/],
  ["weak password", ["Leen", "leen_1", "password", "0512345678", "Customer"], /Password/],
  ["non-Saudi mobile", ["Leen", "leen_1", "Secret#123", "0112345678", "Customer"], /Saudi mobile/],
  ["unknown user type", ["Leen", "leen_1", "Secret#123", "0512345678", "Admin"], /User type/],
]) {
  test(`signup rejects a ${name}`, () => assert.match(validateSignup(...args), message));
}

test("cargo details are checked", () => {
  const cargo = { category: "food", subcategory: "Dairy", temperature_min: 2, temperature_max: 6 };
  assert.equal(lrsCargoError(cargo), null);
  assert.match(lrsCargoError({ ...cargo, category: "unknown" }), /category/);
  assert.match(lrsCargoError({ ...cargo, temperature_min: 9 }), /temperature range/);
  assert.match(lrsCargoError({ ...cargo, un_number: "1203" }), /UN number/);
  assert.match(lrsCargoError({ category: "other", subcategory: "Other" }), /other goods/);
});

test("truck capabilities are checked", () => {
  const truck = {
    accepted_categories: [{ category: "food", subcategories: ["Dairy"] }],
    current_cargo: [],
    capabilities: { compartments: 1, equipment_notes: "" },
  };
  assert.equal(lrsValidateTruckPayload(truck), null);
  assert.match(lrsValidateTruckPayload({}), /Missing truck/);
  assert.match(
    lrsValidateTruckPayload({ ...truck, capabilities: { compartments: 0, equipment_notes: "" } }),
    /compartments/,
  );
  assert.match(
    lrsValidateTruckPayload({
      ...truck,
      capabilities: { compartments: 1, equipment_notes: "", refrigeration: true, temperature_min: 8, temperature_max: 2 },
    }),
    /refrigeration/,
  );
});
