import assert from "node:assert/strict";
import test from "node:test";
import { validateFarmerPassword, validatePassword } from "./passwords.mjs";

test("farmer passwords must be between 6 and 8 characters", () => {
  assert.equal(validateFarmerPassword("12345"), false);
  assert.equal(validateFarmerPassword("123456"), true);
  assert.equal(validateFarmerPassword("12345678"), true);
  assert.equal(validateFarmerPassword("123456789"), false);
});

test("administrator passwords retain the 12 to 128 character rule", () => {
  assert.equal(validatePassword("12345678901"), false);
  assert.equal(validatePassword("123456789012"), true);
  assert.equal(validatePassword("x".repeat(128)), true);
  assert.equal(validatePassword("x".repeat(129)), false);
});
