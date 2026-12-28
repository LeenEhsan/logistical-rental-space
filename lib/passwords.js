const crypto = require("crypto");

/* =========================================================
   PASSWORD HASHING (scrypt, random salt per user)
   ========================================================= */
function hashPassword(password, done) {
  const salt = crypto.randomBytes(16).toString("hex");
  crypto.scrypt(password, salt, 64, (err, key) =>
    done(err, err ? null : `${salt}:${key.toString("hex")}`),
  );
}

function verifyPassword(password, stored, done) {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash) return done(null, false);
  crypto.scrypt(password, salt, 64, (err, key) => {
    if (err) return done(err);
    const expected = Buffer.from(hash, "hex");
    done(null, expected.length === key.length && crypto.timingSafeEqual(expected, key));
  });
}

module.exports = { hashPassword, verifyPassword };
