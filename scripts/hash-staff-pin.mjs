import bcrypt from "bcryptjs";

const pin = process.argv[2];

if (!pin || !/^\d{4,8}$/.test(pin)) {
  console.error("Usage: npm run hash-pin -- 1234");
  console.error("The PIN must be 4 to 8 digits.");
  process.exit(1);
}

const hash = await bcrypt.hash(pin, 10);
console.log(hash);
