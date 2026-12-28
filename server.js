require("dotenv").config();
const crypto = require("crypto");
const express = require("express");
const mysql = require("mysql");
const bodyParser = require("body-parser");
const cors = require("cors");
const path = require("path");
const http = require("http");
const { Server } = require("socket.io");

const PROJECT_ROOT = path.join(__dirname, "public");
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

app.use(express.static(PROJECT_ROOT));

app.get("/", (req, res) => {
  res.sendFile(path.join(PROJECT_ROOT, "HTML", "HomePage.html"));
});

/* =========================================================
   DATABASE CONNECTION
   ========================================================= */
let dbInstance = null;
function getDBConnection() {
  if (!dbInstance) {
    dbInstance = mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME || "logistical_rental_space",
      port: Number(process.env.DB_PORT) || 3306,
    });

    dbInstance.connect((err) => {
      if (err) {
        console.error("Database connection failed:", err);
        return;
      }
      console.log("MySQL connected");
    });
  }
  return dbInstance;
}

const db = getDBConnection();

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

// The Maps key is sent to the browser by design. Restrict it by domain.
app.get("/api/config", (req, res) => {
  res.json({ googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || "" });
});

function validateSignup(fullname, username, password, mobile, user_type) {
  if (!fullname || fullname.trim().length < 3) {
    return "Full name must be at least 3 characters.";
  }
  const usernamePattern = /^[A-Za-z][A-Za-z0-9_]{2,19}$/;
  if (!usernamePattern.test(username)) {
    return "Username must start with a letter and be 3–20 characters.";
  }
  const passwordPattern =
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!\"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]).{8,}$/;
  if (!passwordPattern.test(password)) {
    return "Password must include uppercase, lowercase, number, special symbol, and be at least 8 characters.";
  }
  const mobilePattern = /^(05\d{8}|9665\d{8})$/;
  if (!mobilePattern.test(mobile)) {
    return "Enter a valid Saudi mobile number (05xxxxxxxx or 9665xxxxxxxx).";
  }
  const allowedTypes = ["Truck owner", "Customer"];
  if (!allowedTypes.includes(user_type)) {
    return "User type must be either 'Truck owner' or 'Customer'.";
  }
  return null;
}

/* =========================================================
   NOTIFICATION HELPER
   ========================================================= */

function createNotification(data) {
  const {
    user_id,
    sender_id,
    type,
    body,
    room_code,
    booking_id,
    truck_ad_id,
    offer_id,
  } = data;

  const sql = `
    INSERT INTO notifications
    (user_id, sender_id, type, body, room_code, booking_id, truck_ad_id, offer_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `;

  if (!data.body) {
    data.body = "New notification";
  }

  db.query(
    sql,
    [
      user_id,
      sender_id,
      type,
      body,
      room_code || null,
      booking_id || null,
      truck_ad_id || null,
      offer_id || null,
    ],
    (err, result) => {
      if (err) {
        console.error("Notification insert error:", err);
        return;
      }

      const fetchSql = `
  SELECT
    n.id,
    n.user_id,
    n.sender_id,
    n.type,
    n.body,
    n.room_code,
    n.booking_id,
    n.truck_ad_id,
    n.offer_id,
    n.is_read,
    n.created_at,
    u.fullname AS sender_name,
    ta.pickup_location,
    ta.dropoff_location,
    cr.current_offer,
    b.price AS booking_price,
    b.weight_requested AS booked_capacity,
    ta.max_volume,
    ta.max_weight,
o.truck_type,
o.truck_departure_date
  FROM notifications n
  LEFT JOIN offers o ON n.offer_id = o.id
  LEFT JOIN users u ON n.sender_id = u.id
  LEFT JOIN truck_ads ta ON n.truck_ad_id = ta.id
  LEFT JOIN chat_rooms cr ON n.room_code = cr.room_code
  LEFT JOIN bookings b ON n.booking_id = b.id
  WHERE n.id = ?
  LIMIT 1
`;

      db.query(fetchSql, [result.insertId], (fetchErr, rows) => {
        if (fetchErr) {
          console.error("Notification fetch after insert error:", fetchErr);
          return;
        }

        if (rows.length) {
          io.to(`user_${user_id}`).emit("new_notification", rows[0]);
        }
      });
    },
  );
}

app.post("/signup", (req, res) => {
  const { fullname, username, password, mobile, user_type } = req.body;

  const validationError = validateSignup(
    fullname,
    username,
    password,
    mobile,
    user_type,
  );
  if (validationError) {
    return res.json({ success: false, message: validationError });
  }

  const checkUser = "SELECT * FROM users WHERE username = ?";
  db.query(checkUser, [username], (err, result) => {
    if (err) return res.json({ success: false, message: "Database error" });
    if (result.length > 0) {
      return res.json({ success: false, message: "Username already exists" });
    }

    const sql = `
      INSERT INTO users (fullname, username, password, mobile, user_type)
      VALUES (?, ?, ?, ?, ?)
    `;
    hashPassword(password, (hashErr, hashed) => {
      if (hashErr) return res.status(500).json({ success: false, message: "Server error" });
      db.query(sql, [fullname, username, hashed, mobile, user_type], (err2) => {
        if (err2)
          return res.json({
            success: false,
            message: "Database insert error",
          });
        res.json({ success: true, message: "Signup successful" });
      });
    });
  });
});

app.post("/login", (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.json({
      success: false,
      message: "Username and password are required",
    });
  }

  const sql =
    "SELECT id, username, password, user_type FROM users WHERE BINARY username = ?";
  db.query(sql, [username], (err, result) => {
    if (err) return res.json({ success: false, message: "Database error" });
    if (result.length === 0) {
      return res.json({ success: false, message: "Username not found" });
    }

    const user = result[0];
    verifyPassword(password, user.password, (verifyErr, valid) => {
      if (verifyErr) return res.status(500).json({ success: false, message: "Server error" });
      if (!valid) return res.json({ success: false, message: "Wrong password" });

      res.json({
        success: true,
        message: "Login successful",
        username: user.username,
        user_id: user.id,
        user_type: user.user_type,
      });
    });
  });
});


// Store detailed cargo profile separately to preserve legacy truck_ads/truck_req data.
const LRS_CARGO_KEYS = new Set(['general','electronics','food','medical','agriculture','construction','equipment','liquids','chemicals','dangerous','vehicles','special','other']);
function lrsCargoError(c) {
 if (!c || !LRS_CARGO_KEYS.has(c.category) || typeof c.subcategory!=='string' || !c.subcategory.trim() || c.subcategory.length>120) return 'Invalid cargo category or subcategory.';
 if (c.category==='other' && (typeof c.other_name!=='string'||!c.other_name.trim()||c.other_name.length>120)) return 'Specify the other goods type.';
 if (c.description && String(c.description).length>300) return 'Cargo description too long.';
 if (c.handling && String(c.handling).length>500) return 'Handling instructions too long.';
 if (c.un_number && !/^UN\d{4}$/i.test(c.un_number)) return 'UN number must use UN followed by four digits.';
 if (c.temperature_min!=='' && c.temperature_min!=null && !Number.isFinite(Number(c.temperature_min))) return 'Invalid minimum temperature.';
 if (c.temperature_max!=='' && c.temperature_max!=null && !Number.isFinite(Number(c.temperature_max))) return 'Invalid maximum temperature.';
 if (c.temperature_min!=='' && c.temperature_max!=='' && c.temperature_min!=null && c.temperature_max!=null && Number(c.temperature_min)>Number(c.temperature_max)) return 'Invalid temperature range.';
 if (!['unknown','yes','no',''].includes(c.hazard_status||'')) return 'Invalid hazard status.';
 return null;
}
function lrsSaveCargoProfile(sourceType,sourceId,c,done){
 if(!c) return done(null);
 const q=`INSERT INTO lrs_cargo_profiles (source_type,source_id,category,subcategory,description,temperature_min,temperature_max,hazard_status,un_number,handling) VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE category=VALUES(category),subcategory=VALUES(subcategory),description=VALUES(description),temperature_min=VALUES(temperature_min),temperature_max=VALUES(temperature_max),hazard_status=VALUES(hazard_status),un_number=VALUES(un_number),handling=VALUES(handling),verification_status='pending'`;
 const numeric=v=>v===''||v==null?null:Number(v);
 db.query(q,[sourceType,sourceId,c.category,c.subcategory,c.description||null,numeric(c.temperature_min),numeric(c.temperature_max),c.hazard_status||'unknown',c.un_number||null,c.handling||null],done);
}
// Phase 2: truck capabilities and multi-category payload validation.
function lrsValidateTruckPayload(d) {
 if (!d || !Array.isArray(d.accepted_categories) || !d.accepted_categories.length || !Array.isArray(d.current_cargo) || !d.capabilities) return 'Missing truck capabilities or accepted goods.';
 if (d.accepted_categories.length>13 || d.current_cargo.length>30) return 'Too many cargo entries.';
 for (const c of d.accepted_categories) if(!LRS_CARGO_KEYS.has(c.category)||!Array.isArray(c.subcategories)||!c.subcategories.length||c.subcategories.some(x=>typeof x!=='string'||x.length>120)) return 'Invalid accepted goods selection.';
 const cap=d.capabilities;
 if(!Number.isInteger(cap.compartments)||cap.compartments<1||cap.compartments>20)return 'Invalid compartments.';
 if(typeof cap.equipment_notes!=='string'||cap.equipment_notes.length>300)return 'Invalid equipment notes.';
 if(cap.refrigeration && (cap.temperature_min===''||cap.temperature_max===''||!Number.isFinite(Number(cap.temperature_min))||!Number.isFinite(Number(cap.temperature_max))||Number(cap.temperature_min)>Number(cap.temperature_max)))return 'Invalid refrigeration range.';
 for(const c of d.current_cargo)if(!LRS_CARGO_KEYS.has(c.category)||typeof c.subcategory!=='string'||!c.subcategory.trim()||c.subcategory.length>120||!Number.isFinite(c.weight)||c.weight<=0||!Number.isFinite(c.volume)||c.volume<=0||typeof c.notes!=='string'||c.notes.length>300)return 'Invalid current cargo.';
 return null;
}
function lrsSaveTruckDetails(adId,d,callback){
 const cap=d.capabilities;
 const sql='INSERT INTO lrs_truck_capabilities (truck_ad_id,refrigeration,partitions,lift,restraints,temperature_min,temperature_max,compartments,equipment_notes,verification_status) VALUES (?,?,?,?,?,?,?,?,?,?)';
 db.query(sql,[adId,!!cap.refrigeration,!!cap.partitions,!!cap.lift,!!cap.restraints,cap.refrigeration?Number(cap.temperature_min):null,cap.refrigeration?Number(cap.temperature_max):null,cap.compartments,cap.equipment_notes,'pending'],err=>{
  if(err)return callback(err);
  const accepted=d.accepted_categories.flatMap(c=>c.subcategories.map(sub=>[adId,c.category,sub]));
  db.query('INSERT INTO lrs_truck_accepted_goods (truck_ad_id,category,subcategory) VALUES ?', [accepted],err=>{
   if(err)return callback(err);
   if(!d.current_cargo.length)return callback(null);
   const loaded=d.current_cargo.map(c=>[adId,c.category,c.subcategory,c.weight,c.volume,c.notes,'pending']);
   db.query('INSERT INTO lrs_truck_current_cargo (truck_ad_id,category,subcategory,weight,volume,notes,review_status) VALUES ?', [loaded],callback);
  });
 });
}
app.post("/postAd", (req, res) => {
  const truckDetails = req.body.truck_details;
  const truckDetailsError = lrsValidateTruckPayload(truckDetails);
  if(truckDetailsError)return res.status(400).json({success:false,message:truckDetailsError});
  const cargo = null;
  if (cargo) {
    const error = lrsCargoError(cargo);
    if (error) return res.status(400).json({success:false,message:error});
  }
  const {
    user_id,
    truck_type,
    truck_id,
    length,
    width,
    height,
    max_volume,
    max_weight,
    current_used_volume,
    current_used_weight,
    accepted_goods,
    restrictions,
    price,
    pickup_location,
    dropoff_location,
    district,
    final_request_date,
    note,
  } = req.body;

  if (!user_id || !truck_type || !pickup_location || !dropoff_location) {
    return res.json({ success: false, message: "Required fields missing." });
  }

  const numericFields = {
    price,
    length,
    width,
    height,
    max_volume,
    max_weight,
    current_used_volume,
    current_used_weight,
  };
  for (const [key, value] of Object.entries(numericFields)) {
    if (value && (isNaN(value) || value < 0)) {
      return res.json({
        success: false,
        message: `${key.replace(/_/g, " ")} must be a valid positive number.`,
      });
    }
  }

  if (restrictions && restrictions.length > 300) {
    return res.json({
      success: false,
      message: "Restrictions too long (max 300 chars).",
    });
  }
  if (note && note.length > 500) {
    return res.json({
      success: false,
      message: "Note too long (max 500 chars).",
    });
  }

  if (final_request_date && new Date(final_request_date) < new Date()) {
    return res.json({
      success: false,
      message: "Final request date cannot be in the past.",
    });
  }

  let goodsArray;
  try {
    goodsArray = Array.isArray(accepted_goods)
      ? accepted_goods
      : JSON.parse(accepted_goods || "[]");
  } catch {
    return res.json({
      success: false,
      message: "Invalid accepted goods format.",
    });
  }

  const numMaxVolume = Number(max_volume) || 0;
  const numMaxWeight = Number(max_weight) || 0;
  const numUsedVolume = Number(current_used_volume) || 0;
  const numUsedWeight = Number(current_used_weight) || 0;

  if (numUsedVolume > numMaxVolume) {
    return res.json({
      success: false,
      message: "Current used volume cannot be greater than maximum volume.",
    });
  }

  if (numUsedWeight > numMaxWeight) {
    return res.json({
      success: false,
      message: "Current used weight cannot be greater than maximum weight.",
    });
  }

  const capacity = Math.min(numMaxVolume, numMaxWeight) || 1;

  const query = `
    INSERT INTO truck_ads (
      user_id, truck_type, truck_id, length, width, height,
      max_volume, max_weight, current_used_volume, current_used_weight,
      accepted_goods, restrictions, price,
      pickup_location, dropoff_location, district, final_request_date, note, capacity
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  db.query(
    query,
    [
      user_id,
      truck_type,
      truck_id,
      length,
      width,
      height,
      numMaxVolume,
      numMaxWeight,
      current_used_volume,
      current_used_weight,
      JSON.stringify(goodsArray),
      restrictions,
      price,
      pickup_location,
      dropoff_location,
      district,
      final_request_date,
      note,
      capacity,
    ],
    (err, result) => {
      if (err) {
        console.error("Error inserting truck ad:", err);
        return res.json({
          success: false,
          message: "Database error while inserting ad.",
        });
      }
      lrsSaveCargoProfile('truck_ad', result.insertId, cargo, (profileErr) => {
        if (profileErr) {
          console.error('Cargo profile save failed:', profileErr);
          return res.status(500).json({success:false,message:'Truck ad created but cargo details could not be saved. Contact support before retrying.'});
        }
        lrsSaveTruckDetails(result.insertId,truckDetails,(detailsErr)=>{
          if(detailsErr){console.error('Truck details save failed:',detailsErr);return res.status(500).json({success:false,message:'Truck ad created but truck details could not be saved. Check the ad before retrying.'});}
          res.json({success:true,message:'Truck ad posted. Cargo eligibility requires verification.'});
        });
      });
    },
  );
});

app.get("/dashboard-stats", (req, res) => {
  const user_id = req.query.user_id;

  if (!user_id) {
    return res.json({ success: false, message: "user_id is required." });
  }

  const sql = `
    SELECT
      (SELECT COUNT(*) FROM truck_ads WHERE user_id = ?) AS total_listings,
      (SELECT COUNT(*) FROM bookings 
         WHERE truck_ad_id IN (SELECT id FROM truck_ads WHERE user_id = ?) 
      ) AS total_bookings
  `;

  db.query(sql, [user_id, user_id], (err, result) => {
    if (err) {
      console.error("Error fetching dashboard stats:", err);
      return res.json({
        success: false,
        message: "Database error while fetching dashboard stats.",
      });
    }

    const stats = result[0] || {};

    res.json({
      success: true,
      total_listings: stats.total_listings || 0,
      total_bookings: stats.total_bookings || 0,
    });
  });
});

app.get("/api/dashboard/summary/:userId", (req, res) => {
  const userId = Number(req.params.userId);

  if (!userId) {
    return res.json({ success: false, message: "Invalid user id" });
  }

  const statsSql = `
    SELECT
      (SELECT COUNT(*) FROM truck_ads WHERE user_id = ?) AS total_listings,
      (SELECT COUNT(*)
       FROM bookings b
       INNER JOIN truck_ads ta ON b.truck_ad_id = ta.id
       WHERE ta.user_id = ?) AS total_bookings,
      (SELECT COUNT(*)
       FROM notifications
       WHERE user_id = ? AND is_read = 0) AS unread_notifications
  `;

  const upcomingSql = `
    SELECT
      b.id,
      b.status,
      b.trip_date,
      b.booking_date,
      b.pickup_location,
      b.dropoff_location,
      b.price,
      b.weight_requested,
      ta.truck_type,
      ta.truck_id,
      u.fullname AS customer_name
    FROM bookings b
    INNER JOIN truck_ads ta ON b.truck_ad_id = ta.id
    INNER JOIN users u ON b.customer_id = u.id
    WHERE ta.user_id = ?
      AND LOWER(COALESCE(b.status, 'pending')) IN ('pending', 'approved', 'in transit')
    ORDER BY
      CASE
        WHEN LOWER(COALESCE(b.status, 'pending')) = 'approved' THEN 1
        WHEN LOWER(COALESCE(b.status, 'pending')) = 'in transit' THEN 2
        WHEN LOWER(COALESCE(b.status, 'pending')) = 'pending' THEN 3
        ELSE 4
      END,
      b.trip_date ASC,
      b.id DESC
    LIMIT 6
  `;

  const recentAlertsSql = `
    SELECT
      n.id,
      n.type,
      n.body,
      n.is_read,
      n.created_at,
      u.fullname AS sender_name
    FROM notifications n
    LEFT JOIN users u ON n.sender_id = u.id
    WHERE n.user_id = ?
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT 5
  `;

  db.query(statsSql, [userId, userId, userId], (statsErr, statsRows) => {
    if (statsErr) {
      console.error("Dashboard stats summary error:", statsErr);
      return res.json({ success: false, message: "Database error" });
    }

    db.query(upcomingSql, [userId], (upcomingErr, upcomingRows) => {
      if (upcomingErr) {
        console.error("Dashboard upcoming error:", upcomingErr);
        return res.json({ success: false, message: "Database error" });
      }

      db.query(recentAlertsSql, [userId], (alertsErr, alertRows) => {
        if (alertsErr) {
          console.error("Dashboard alerts error:", alertsErr);
          return res.json({ success: false, message: "Database error" });
        }

        return res.json({
          success: true,
          stats: {
            total_listings: statsRows[0]?.total_listings || 0,
            total_bookings: statsRows[0]?.total_bookings || 0,
            unread_notifications: statsRows[0]?.unread_notifications || 0,
          },
          upcoming: upcomingRows || [],
          recent_alerts: alertRows || [],
        });
      });
    });
  });
});

app.get("/getAds", (req, res) => {
  const sql = `
    SELECT truck_ads.*, users.fullname
    FROM truck_ads
    LEFT JOIN users ON truck_ads.user_id = users.id
    ORDER BY truck_ads.id DESC
  `;

  db.query(sql, (err, result) => {
    if (err) {
      console.error("Error fetching ads:", err);
      return res.json({ success: false, message: "Database error" });
    }

    res.json({ success: true, ads: result });
  });
});

app.get("/getAd/:id", (req, res) => {
  const adId = req.params.id;

  const sql = `
    SELECT truck_ads.*, users.fullname
    FROM truck_ads
    JOIN users ON truck_ads.user_id = users.id
    WHERE truck_ads.id = ?
  `;

  db.query(sql, [adId], (err, result) => {
    if (err) {
      console.error("Error fetching ad details:", err);
      return res.json({ success: false, message: "Database error" });
    }

    if (result.length === 0) {
      return res.json({ success: false, message: "Ad not found" });
    }

    res.json({ success: true, ad: result[0] });
  });
});

app.post("/book", (req, res) => {
  const {
    customer_id,
    truck_ad_id,
    weight_requested,
    price,
    pickup_location,
    dropoff_location,
    route_distance,
    trip_date,
    capacityUnit,
  } = req.body;

  if (!customer_id || !truck_ad_id || !price || !trip_date) {
    return res.json({ success: false, message: "Missing fields" });
  }

  const insertSql = `
    INSERT INTO bookings (
      customer_id, truck_ad_id, weight_requested, price,
      pickup_location, dropoff_location, route_distance, trip_date
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `;

  db.query(
    insertSql,
    [
      customer_id,
      truck_ad_id,
      weight_requested || null,
      price,
      pickup_location || null,
      dropoff_location || null,
      route_distance || null,
      trip_date,
    ],
    (err, result) => {
      if (err) {
        console.error("Booking insert error:", err);
        return res.json({ success: false, message: "Database error" });
      }

      const newBookingId = result.insertId;

      const ownerSql = `
        SELECT user_id
        FROM truck_ads
        WHERE id = ?
        LIMIT 1
      `;

      db.query(ownerSql, [truck_ad_id], (ownerErr, ownerRows) => {
        if (ownerErr) {
          console.error("Owner lookup error:", ownerErr);
          return res.json({ success: false, message: "Database error" });
        }

        if (!ownerRows.length) {
          return res.json({
            success: false,
            message: "Truck owner not found.",
          });
        }

        const ownerId = ownerRows[0].user_id;

        // ✅ مهم: لا نستخدم inquiry room القديمة
        // ✅ كل booking لازم يكون له room مستقلة
        const roomCode = `booking_${newBookingId}`;

        const createRoomSql = `
          INSERT INTO chat_rooms
          (
            room_code,
            owner_id,
            customer_id,
            truck_ad_id,
            booking_id,
            current_offer,
            deal_status,
            customer_accepted,
            owner_accepted
          )
          VALUES (?, ?, ?, ?, ?, ?, 'Pending', 0, 0)
        `;

        db.query(
          createRoomSql,
          [
            roomCode,
            ownerId,
            customer_id,
            truck_ad_id,
            newBookingId,
            Number(price),
          ],
          (roomErr) => {
            if (roomErr) {
              console.error("Create booking room error:", roomErr);
              return res.json({
                success: false,
                message:
                  roomErr.sqlMessage || "Failed to create booking chat room",
              });
            }

            // إشعار رسمي جديد خاص بالبوكينق فقط
            createNotification({
              user_id: ownerId,
              sender_id: customer_id,
              type: "rental_request",
              body: `A customer requested capacity ${weight_requested} with an initial price of SAR ${price}.`,
              room_code: roomCode,
              booking_id: newBookingId,
              truck_ad_id: truck_ad_id,
            });

            return res.json({
              success: true,
              message: "Booking confirmed!",
              room_code: roomCode,
              booking_id: newBookingId,
            });
          },
        );
      });
    },
  );
});

app.get("/getRequests", (req, res) => {
  const sql = `
    SELECT truck_req.*, users.fullname
    FROM truck_req
    LEFT JOIN users ON truck_req.user_id = users.id
    ORDER BY truck_req.id DESC
  `;

  db.query(sql, (err, result) => {
    if (err) {
      console.error("Error fetching requests:", err);
      return res.json({ success: false, message: "Database error" });
    }

    res.json({ success: true, req: result });
  });
});

// Preliminary matching only: does not certify route, physical loading or regulatory compliance.
app.get('/api/cargo/matches/:requestId', (req,res)=>{
 const id=Number(req.params.requestId);
 if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({success:false,message:'Invalid request ID'});
 const q=`SELECT r.id,r.good_weight,r.good_volume,r.pickup_location,r.dropoff_location,
   cp.category,cp.subcategory,cp.hazard_status,cp.temperature_min,cp.temperature_max
   FROM truck_req r LEFT JOIN lrs_cargo_profiles cp ON cp.source_type='request' AND cp.source_id=r.id WHERE r.id=?`;
 db.query(q,[id],(err,rows)=>{
  if(err)return res.status(500).json({success:false,message:'Database error'});
  if(!rows.length)return res.status(404).json({success:false,message:'Request not found'});
  const request=rows[0];
  db.query(`SELECT a.id,a.truck_type,a.pickup_location,a.dropoff_location,a.max_weight,a.max_volume,a.current_used_weight,a.current_used_volume,a.accepted_goods,
  cp.category AS truck_category,cp.hazard_status AS truck_hazard_status,cp.temperature_min AS truck_temp_min,cp.temperature_max AS truck_temp_max
  FROM truck_ads a LEFT JOIN lrs_cargo_profiles cp ON cp.source_type='truck_ad' AND cp.source_id=a.id`,(e,ads)=>{
   if(e)return res.status(500).json({success:false,message:'Database error'});
   const results=ads.map(ad=>{
    const reasons=[];
    if(!request.category || !ad.truck_category)reasons.push('Missing detailed cargo classification');
    else if(request.category!==ad.truck_category)reasons.push('Category not supported by truck profile');
    if(Number(request.good_weight)>Number(ad.max_weight)-Number(ad.current_used_weight))reasons.push('Insufficient remaining weight');
    if(Number(request.good_volume)>Number(ad.max_volume)-Number(ad.current_used_volume))reasons.push('Insufficient remaining volume');
    if(String(request.pickup_location).trim().toLowerCase()!==String(ad.pickup_location).trim().toLowerCase()||String(request.dropoff_location).trim().toLowerCase()!==String(ad.dropoff_location).trim().toLowerCase())reasons.push('Route requires manual review');
    if(['dangerous','chemicals','liquids','medical','special','electronics'].includes(request.category)||request.hazard_status==='yes'||request.hazard_status==='unknown')reasons.push('Regulatory or cargo compatibility verification required');
    if(request.temperature_min!=null && (ad.truck_temp_min==null||Number(ad.truck_temp_min)>Number(request.temperature_min)))reasons.push('Minimum temperature capability not confirmed');
    if(request.temperature_max!=null && (ad.truck_temp_max==null||Number(ad.truck_temp_max)<Number(request.temperature_max)))reasons.push('Maximum temperature capability not confirmed');
    return {truck_ad_id:ad.id,status:reasons.length?'needs_review':'preliminary_match',reasons};
   });
   res.json({success:true,notice:'Preliminary results only. Carrier approval and safety checks are mandatory.',results});
  });
 });
});

app.post("/addRequest", (req, res) => {
  const cargoItems = req.body.cargo_items;
  if (!Array.isArray(cargoItems) || !cargoItems.length || cargoItems.length > 20) return res.status(400).json({success:false,message:'Provide 1–20 cargo items.'});
  for (const c of cargoItems) {
    const err=lrsCargoError(c);
    if(err || !Number.isFinite(Number(c.weight)) || Number(c.weight)<=0 || !Number.isFinite(Number(c.volume)) || Number(c.volume)<=0 || !Number.isInteger(Number(c.quantity)) || Number(c.quantity)<1 || !['Boxes','Pallets','Bags','Barrels','Crates','Bulk'].includes(c.packaging)) return res.status(400).json({success:false,message:err||'Invalid cargo item.'});
  }
  req.body.good_weight = cargoItems.reduce((sum,c)=>sum+Number(c.weight),0);
  req.body.good_volume = cargoItems.reduce((sum,c)=>sum+Number(c.volume),0);
  req.body.good_type = [...new Set(cargoItems.map(c=>c.category))].join(',');
  req.body.quantity = cargoItems.reduce((sum,c)=>sum+Number(c.quantity),0);
  req.body.packaging_method = [...new Set(cargoItems.map(c=>c.packaging))].join(', ').slice(0,40);
  req.body.restrictions = String(req.body.restrictions||'').trim();

  const cargo = null;
  const {
    user_id,
    truck_type,
    good_type,
    restrictions,
    good_weight,
    good_volume,
    quantity,
    packaging_method,
    pickup_location,
    dropoff_location,
    final_request_date,
    note,
  } = req.body;
  if (
    !user_id ||
    !pickup_location ||
    !dropoff_location ||
    !truck_type ||
    !restrictions
  ) {
    return res.json({
      success: false,
      message: "Missing required fields",
    });
  }

  const query = `
    INSERT INTO truck_req (
      user_id,truck_type,good_type,restrictions,good_weight,good_volume,quantity,packaging_method,
      pickup_location, dropoff_location, final_request_date, note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  db.query(
    query,
    [
      user_id,
      truck_type,
      good_type,
      restrictions,
      good_weight,
      good_volume,
      quantity,
      packaging_method,
      pickup_location,
      dropoff_location,
      final_request_date,
      note,
    ],
    (err, result) => {
      if (err) {
        console.error("Insert request error:", err);
        return res.json({
          success: false,
          message: "Database error",
        });
      }
      lrsSaveCargoProfile('request', result.insertId, cargo, (profileErr) => {
        if (profileErr) {
          console.error('Cargo profile save failed:', profileErr);
          return res.status(500).json({success:false,message:'Request created but cargo details could not be saved. Contact support before retrying.'});
        }
        const sql=`INSERT INTO lrs_request_cargo_items (request_id,category,subcategory,other_name,description,weight,volume,quantity,packaging,temperature_min,temperature_max,hazard_status,un_number,handling,review_status) VALUES ?`;
        const numberOrNull=v=>v===''||v==null?null:Number(v);
        const rows=cargoItems.map(c=>[result.insertId,c.category,c.subcategory,c.other_name||null,c.description||null,Number(c.weight),Number(c.volume),Number(c.quantity),c.packaging,numberOrNull(c.temperature_min),numberOrNull(c.temperature_max),c.hazard_status||'unknown',c.un_number||null,c.handling||null,'pending']);
        db.query(sql,[rows],(itemErr)=>{
          if(itemErr){console.error('Cargo items save failed:',itemErr);return res.status(500).json({success:false,message:'Request was created but cargo items could not be saved. Do not retry before checking the request.'});}
          res.json({success:true,message:'Request added. Cargo compatibility review is required before booking.'});
        });
      });
    },
  );
});

app.post("/api/chat/create-inquiry-room", (req, res) => {
  const { customer_id, truck_ad_id } = req.body;

  if (!customer_id || !truck_ad_id) {
    return res.json({
      success: false,
      message: "customer_id and truck_ad_id are required",
    });
  }

  const adSql = `
    SELECT id, user_id
    FROM truck_ads
    WHERE id = ?
    LIMIT 1
  `;

  db.query(adSql, [truck_ad_id], (adErr, adRows) => {
    if (adErr) {
      console.error("Inquiry room ad lookup error:", adErr);
      return res.status(500).json({
        success: false,
        message: "Database error",
      });
    }

    if (!adRows.length) {
      return res.json({
        success: false,
        message: "Ad not found",
      });
    }

    const ownerId = adRows[0].user_id;

    const existingRoomSql = `
      SELECT room_code
      FROM chat_rooms
      WHERE owner_id = ?
        AND customer_id = ?
        AND truck_ad_id = ?
        AND (booking_id IS NULL OR booking_id = 0)
      LIMIT 1
    `;

    db.query(
      existingRoomSql,
      [ownerId, customer_id, truck_ad_id],
      (existingErr, existingRows) => {
        if (existingErr) {
          console.error("Inquiry room existing lookup error:", existingErr);
          return res.status(500).json({
            success: false,
            message: "Database error",
          });
        }

        if (existingRows.length) {
          return res.json({
            success: true,
            room_code: existingRows[0].room_code,
            reused: true,
          });
        }

        const roomCode = `inquiry_${truck_ad_id}_${customer_id}_${Date.now()}`;

        const createRoomSql = `
          INSERT INTO chat_rooms
          (room_code, owner_id, customer_id, truck_ad_id, booking_id, current_offer, deal_status)
          VALUES (?, ?, ?, ?, NULL, NULL, 'Inquiry')
        `;

        db.query(
          createRoomSql,
          [roomCode, ownerId, customer_id, truck_ad_id],
          (roomErr) => {
            if (roomErr) {
              console.error("Create inquiry room error:", roomErr);
              return res.status(500).json({
                success: false,
                message: "Failed to create inquiry room",
              });
            }

            createNotification({
              user_id: ownerId,
              sender_id: customer_id,
              type: "message",
              body: "A customer started a chat about your truck ad.",
              room_code: roomCode,
              truck_ad_id: truck_ad_id,
            });

            return res.json({
              success: true,
              room_code: roomCode,
              reused: false,
            });
          },
        );
      },
    );
  });
});

//google
app.get("/api/my-shipments", (req, res) => {
  const customer_id = req.query.customer_id;

  if (!customer_id) {
    return res.json({ success: false, message: "customer_id is required" });
  }


  const sql = `
    SELECT
      b.id AS shipment_id,
      b.status,
      b.pickup_location,
      b.dropoff_location,
      b.pickup_lat,
      b.pickup_lng,
      b.dropoff_lat,
      b.dropoff_lng,
      b.route_distance,
      b.trip_date,
      b.booking_date,
      ta.truck_type,
      ta.truck_id,
      u.fullname AS truck_owner_name
    FROM bookings b
    JOIN truck_ads ta ON b.truck_ad_id = ta.id
    JOIN users u ON ta.user_id = u.id
    WHERE b.customer_id = ?
      AND LOWER(b.status) IN ('approved', 'in transit')
    ORDER BY b.booking_date DESC, b.id DESC
  `;

  db.query(sql, [customer_id], (err, rows) => {
    if (err) {
      console.error("Error fetching shipments:", err);
      return res.status(500).json({ success: false });
    }


    return res.json({ success: true, shipments: rows || [] });
  });
});

//google
const simTimers = {};
const DEFAULT_START = { lat: 24.7136, lng: 46.6753 };

app.post("/api/sim/start/:shipmentId", (req, res) => {
  const { shipmentId } = req.params;

  const startLat =
    req.body && req.body.lat !== undefined
      ? Number(req.body.lat)
      : DEFAULT_START.lat;

  const startLng =
    req.body && req.body.lng !== undefined
      ? Number(req.body.lng)
      : DEFAULT_START.lng;

  if (Number.isNaN(startLat) || Number.isNaN(startLng)) {
    return res.json({ success: false });
  }

  const bookingSql = `
    SELECT id, customer_id, status, truck_ad_id
    FROM bookings
    WHERE id = ?
    LIMIT 1
  `;

  db.query(bookingSql, [shipmentId], (bookingErr, bookingRows) => {
    if (bookingErr) {
      console.error("Booking lookup error:", bookingErr);
      return res.status(500).json({ success: false });
    }

    if (!bookingRows.length) {
      return res.status(404).json({
        success: false,
        message: "Shipment not found",
      });
    }

    const booking = bookingRows[0];

    const upsertSql = `
      INSERT INTO shipment_tracking (shipment_id, lat, lng)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE lat = VALUES(lat), lng = VALUES(lng)
    `;

    db.query(upsertSql, [shipmentId, startLat, startLng], (err) => {
      if (err) return res.status(500).json({ success: false });

      if (!simTimers[shipmentId]) {
        simTimers[shipmentId] = setInterval(() => {
          const driftLat = 0.0015;
          const driftLng = 0.001;
          const jitterLat = (Math.random() - 0.5) * 0.0006;
          const jitterLng = (Math.random() - 0.5) * 0.0006;

          db.query(
            `UPDATE shipment_tracking
             SET lat = lat + ?, lng = lng + ?
             WHERE shipment_id = ?`,
            [driftLat + jitterLat, driftLng + jitterLng, shipmentId],
          );
        }, 3001);
      }

      // أرسل الإشعار مرة واحدة فقط عند أول انتقال من Approved إلى In Transit
      if (String(booking.status).toLowerCase() === "approved") {
        db.query(
          `UPDATE bookings
           SET status = 'In Transit'
           WHERE id = ?`,
          [shipmentId],
          (updateErr) => {
            if (updateErr) {
              console.error("Booking status update error:", updateErr);
              return res.json({ success: true });
            }

            createNotification({
              user_id: booking.customer_id,
              sender_id: null,
              type: "shipment_started",
              body: "Your shipment has started moving and is now in transit.",
              booking_id: booking.id,
              truck_ad_id: booking.truck_ad_id,
            });

            return res.json({ success: true });
          },
        );
      } else {
        return res.json({ success: true });
      }
    });
  });
});

app.post("/addOffer", (req, res) => {
  const {
    owner_id,
    truck_req_id,
    fullname,
    truck_id,
    truck_type,
    truck_departure_date,
  } = req.body;


  if (
    !owner_id ||
    !truck_req_id ||
    !fullname ||
    !truck_id ||
    !truck_type ||
    !truck_departure_date
  ) {
    return res.json({
      success: false,
      message: "Missing required fields",
    });
  }

  const sql = `
    INSERT INTO offers (
      owner_id,
      truck_req_id,
      fullname,
      truck_id,
      truck_type,
      truck_departure_date
    )
    VALUES (?, ?, ?, ?, ?, ?)
  `;

  db.query(
    sql,
    [
      owner_id,
      truck_req_id,
      fullname,
      truck_id,
      truck_type,
      truck_departure_date,
    ],
    (err, result) => {
      if (err) {
        console.error("Add offer error:", err);
        return res.json({
          success: false,
          message: "Database error",
        });
      }

      const offerId = result.insertId;

      const getRequestSql = `
        SELECT id, user_id
        FROM truck_req
        WHERE id = ?
        LIMIT 1
      `;

      db.query(getRequestSql, [truck_req_id], (reqErr, rows) => {
        if (reqErr) {
          console.error("Fetch request owner error:", reqErr);
          return res.json({
            success: false,
            message: "Failed to fetch request owner",
          });
        }


        if (!rows.length) {
          console.error("No truck request found for id:", truck_req_id);
          return res.json({
            success: false,
            message: "Request not found",
          });
        }

        const customerId = rows[0].user_id;

        createNotification({
          user_id: customerId,
          sender_id: owner_id,
          type: "offer",
          body: `New offer received from ${fullname} for your request.`,
          offer_id: offerId, // 🔥 مهم
        });


        return res.json({
          success: true,
          message: "Offer sent successfully",
          offer_id: offerId,
        });
      });
    },
  );
});
//google
app.post("/api/sim/stop/:shipmentId", (req, res) => {
  const { shipmentId } = req.params;

  if (simTimers[shipmentId]) {
    clearInterval(simTimers[shipmentId]);
    delete simTimers[shipmentId];
  }

  return res.json({ success: true });
});

//google
app.post("/api/sim/update/:shipmentId", (req, res) => {
  const { shipmentId } = req.params;
  const { lat, lng } = req.body;

  if (lat == null || lng == null) {
    return res.json({ success: false, message: "lat/lng required" });
  }

  const sql = `
    INSERT INTO shipment_tracking (shipment_id, lat, lng)
    VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE lat = VALUES(lat), lng = VALUES(lng)
  `;

  db.query(sql, [shipmentId, lat, lng], (err) => {
    if (err) {
      console.error("Sim update error:", err);
      return res.status(500).json({ success: false });
    }

    res.json({ success: true });
  });
});

/* =========================================================
   REAL TIME CHAT ROOM
   ========================================================= */

app.get("/api/chat/room/:roomCode", (req, res) => {
  const { roomCode } = req.params;

  const sql = `
  SELECT
    cr.room_code,
    cr.booking_id,
    cr.truck_ad_id,
    cr.customer_id,
    cr.owner_id,
    cr.current_offer,
    cr.deal_status,
    cr.customer_accepted,
    cr.owner_accepted,
    b.price AS booking_price
  FROM chat_rooms cr
  LEFT JOIN bookings b ON cr.booking_id = b.id
  WHERE cr.room_code = ?
  LIMIT 1
`;

  db.query(sql, [roomCode], (err, rows) => {
    if (err) {
      console.error("Chat room fetch error:", err);
      return res.json({ success: false, message: "Database error" });
    }

    if (!rows.length) {
      return res.json({
        success: true,
        room: {
          room_code: roomCode,
          current_offer: null,
          deal_status: "Pending",
        },
      });
    }

    res.json({ success: true, room: rows[0] });
  });
});

app.get("/api/chat/messages/:roomCode", (req, res) => {
  const { roomCode } = req.params;

  const sql = `
  SELECT
    cm.id,
    cm.room_code,
    cm.sender_id,
    cm.message_text,
    cm.message_type,
    cm.created_at,
    cm.client_msg_id,
    cm.delivered_to_receiver,
    cm.is_seen,
    cm.seen_at,
    u.fullname AS sender_name
  FROM chat_messages cm
  LEFT JOIN users u ON cm.sender_id = u.id
  WHERE cm.room_code = ?
  ORDER BY cm.created_at ASC, cm.id ASC
`;

  db.query(sql, [roomCode], (err, rows) => {
    if (err) {
      console.error("Chat messages fetch error:", err);
      return res.json({ success: false, message: "Database error" });
    }

    res.json({ success: true, messages: rows || [] });
  });
});

io.on("connection", (socket) => {
  console.log("User connected to socket:", socket.id);

  socket.on("typing_start", ({ roomCode, senderId }) => {
    if (!roomCode || !senderId) return;

    socket.to(roomCode).emit("typing_start", {
      roomCode,
      senderId,
    });
  });

  socket.on("typing_stop", ({ roomCode, senderId }) => {
    if (!roomCode || !senderId) return;

    socket.to(roomCode).emit("typing_stop", {
      roomCode,
      senderId,
    });
  });

  socket.on("join_user_room", (userId) => {
    if (!userId) return;
    socket.join(`user_${userId}`);
    console.log(`Socket ${socket.id} joined user room: user_${userId}`);
  });

  socket.on("join_room", (roomCode) => {
    if (!roomCode) return;
    socket.join(roomCode);
    console.log(`Socket ${socket.id} joined chat room: ${roomCode}`);
  });

  socket.on("send_message", (data) => {
    const roomCode = data.roomCode;
    const senderId = data.senderId;
    const text = data.text;
    const messageType = data.messageType || "text";
    const offerValue = data.offerValue ?? null;
    const clientMsgId = data.clientMsgId || null;

    if (!roomCode || !senderId || !text) return;

    const roomInfoSql = `
    SELECT room_code, customer_id, owner_id, booking_id, truck_ad_id, current_offer, deal_status
    FROM chat_rooms
    WHERE room_code = ?
    LIMIT 1
  `;

    db.query(roomInfoSql, [roomCode], (roomInfoErr, roomInfoRows) => {
      if (roomInfoErr) {
        console.error("Room info lookup error:", roomInfoErr);
        return;
      }

      if (!roomInfoRows.length) {
        console.error("Chat room not found:", roomCode);
        return;
      }

      const room = roomInfoRows[0];

      if (
        messageType === "offer" &&
        (room.deal_status === "Accepted" || room.deal_status === "Rejected")
      ) {
        socket.emit("message_blocked", {
          reason: "Negotiation is closed. No more offers can be sent.",
        });
        return;
      }

      const insertMsgSql = `
      INSERT INTO chat_messages (room_code, sender_id, message_type, message_text)
      VALUES (?, ?, ?, ?)
    `;

      db.query(
        insertMsgSql,
        [roomCode, senderId, messageType, text],
        (msgErr, msgResult) => {
          if (msgErr) {
            console.error("Insert message error:", msgErr);
            return;
          }

          const afterInsert = () => {
            const getSenderSql = `
            SELECT fullname
            FROM users
            WHERE id = ?
            LIMIT 1
          `;

            db.query(getSenderSql, [senderId], (userErr, userRows) => {
              const senderName =
                !userErr && userRows.length ? userRows[0].fullname : "User";

              const payload = {
                id: msgResult.insertId,
                room_code: roomCode,
                sender_id: senderId,
                sender_name: senderName,
                message_text: text,
                message_type: messageType,
                created_at: new Date().toISOString(),
              };

              io.to(roomCode).emit("receive_message", payload);

              const targetUserId =
                Number(senderId) === Number(room.owner_id)
                  ? room.customer_id
                  : room.owner_id;

              createNotification({
                user_id: targetUserId,
                sender_id: senderId,
                type: "message",
                body: text,
                room_code: room.room_code,
                booking_id: room.booking_id,
                truck_ad_id: room.truck_ad_id,
              });
            });
          };

          if (messageType === "offer" && offerValue != null) {
            const updateOfferSql = `
            UPDATE chat_rooms
            SET current_offer = ?
            WHERE room_code = ?
          `;

            db.query(updateOfferSql, [offerValue, roomCode], (offerErr) => {
              if (offerErr) {
                console.error("Update current offer error:", offerErr);
                return;
              }

              afterInsert();
            });
          } else {
            afterInsert();
          }
        },
      );
    });
  });

  socket.on("update_status", (data) => {
    const { roomCode, senderId, status } = data || {};

    if (!roomCode || !senderId || !status) return;

    const allowed = ["Accepted", "Rejected"];
    if (!allowed.includes(status)) return;

    const getRoomSql = `
  SELECT room_code, customer_id, owner_id, booking_id, truck_ad_id,
         customer_accepted, owner_accepted, current_offer
  FROM chat_rooms
  WHERE room_code = ?
  LIMIT 1
`;

    db.query(getRoomSql, [roomCode], (roomErr, roomRows) => {
      if (roomErr) {
        console.error("Fetch room before status update error:", roomErr);
        return;
      }

      if (!roomRows.length) {
        console.error("Chat room not found for status update:", roomCode);
        return;
      }

      const room = roomRows[0];

      // أي رفض = رفض مباشر ونهائي
      if (status === "Rejected") {
        const rejectSql = `
          UPDATE chat_rooms
          SET deal_status = 'Rejected',
              customer_accepted = 0,
              owner_accepted = 0
          WHERE room_code = ?
        `;

        db.query(rejectSql, [roomCode], (err) => {
          if (err) {
            console.error("Reject status update error:", err);
            return;
          }

          io.to(roomCode).emit("status_updated", {
            roomCode,
            status: "Rejected",
            acceptedBy: null,
          });

          const targetUserId =
            Number(senderId) === Number(room.owner_id)
              ? room.customer_id
              : room.owner_id;

          createNotification({
            user_id: targetUserId,
            sender_id: senderId,
            type: "rejected",
            body: "The negotiation has been rejected.",
            room_code: room.room_code,
            booking_id: room.booking_id,
            truck_ad_id: room.truck_ad_id,
          });
        });

        return;
      }

      // Accepted
      let customerAccepted = Number(room.customer_accepted) || 0;
      let ownerAccepted = Number(room.owner_accepted) || 0;

      if (Number(senderId) === Number(room.customer_id)) {
        customerAccepted = 1;
      } else if (Number(senderId) === Number(room.owner_id)) {
        ownerAccepted = 1;
      } else {
        console.error("Sender is neither customer nor owner:", senderId);
        return;
      }

      const updateFlagsSql = `
        UPDATE chat_rooms
        SET customer_accepted = ?, owner_accepted = ?
        WHERE room_code = ?
      `;

      db.query(
        updateFlagsSql,
        [customerAccepted, ownerAccepted, roomCode],
        (flagsErr) => {
          if (flagsErr) {
            console.error("Update acceptance flags error:", flagsErr);
            return;
          }

          // إذا الطرفان وافقا => Accepted نهائي
          if (customerAccepted && ownerAccepted) {
            const finalPrice = Number(room.current_offer) || 0;

            const acceptSql = `
    UPDATE chat_rooms
    SET deal_status = 'Accepted'
    WHERE room_code = ?
  `;

            db.query(acceptSql, [roomCode], (acceptErr) => {
              if (acceptErr) {
                console.error("Final accept update error:", acceptErr);
                return;
              }

              db.query(
                "UPDATE bookings SET status = 'Approved', price = ? WHERE id = ?",
                [finalPrice, room.booking_id],
                (bookingErr) => {
                  if (bookingErr) {
                    console.error("Update booking status error:", bookingErr);
                    return;
                  }

                  io.to(roomCode).emit("status_updated", {
                    roomCode,
                    status: "Accepted",
                    acceptedBy: senderId,
                    bookingId: room.booking_id,
                    agreedPrice: finalPrice,
                  });

                  const targetUserId =
                    Number(senderId) === Number(room.owner_id)
                      ? room.customer_id
                      : room.owner_id;

                  createNotification({
                    user_id: targetUserId,
                    sender_id: senderId,
                    type: "approved",
                    body: `Both parties approved the deal at ${finalPrice} SAR.`,
                    room_code: room.room_code,
                    booking_id: room.booking_id,
                    truck_ad_id: room.truck_ad_id,
                  });
                },
              );
            });
          } else {
            // قبول طرف واحد فقط => Waiting
            io.to(roomCode).emit("status_updated", {
              roomCode,
              status: "Waiting",
              acceptedBy: senderId,
              bookingId: room.booking_id,
            });

            const targetUserId =
              Number(senderId) === Number(room.owner_id)
                ? room.customer_id
                : room.owner_id;

            createNotification({
              user_id: targetUserId,
              sender_id: senderId,
              type: "pending_approval",
              body: "A booking request is waiting for your approval.",
              room_code: room.room_code,
              booking_id: room.booking_id,
              truck_ad_id: room.truck_ad_id,
            });
          }
        },
      );
    });
  });

  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);
  });
});

/* =========================================================
   NOTIFICATIONS API
   ========================================================= */

app.get("/api/notifications/:userId", (req, res) => {
  const userId = Number(req.params.userId);

  if (!userId) {
    return res.json({ success: false, message: "Invalid user id" });
  }

  const sql = `
  SELECT
  n.id,
  n.user_id,
  n.sender_id,
  n.type,
  n.body,
  n.room_code,
  n.booking_id,
  n.truck_ad_id,
  n.offer_id,
  n.is_read,
  n.created_at,
  u.fullname AS sender_name,
  ta.pickup_location,
  ta.dropoff_location,
  cr.current_offer,
  b.price AS booking_price,
  b.weight_requested AS booked_capacity,
  ta.max_volume,
  ta.max_weight,
  o.truck_type,
  o.truck_departure_date
FROM notifications n
LEFT JOIN offers o ON n.offer_id = o.id
LEFT JOIN users u ON n.sender_id = u.id
LEFT JOIN truck_ads ta ON n.truck_ad_id = ta.id
LEFT JOIN chat_rooms cr ON n.room_code = cr.room_code
LEFT JOIN bookings b ON n.booking_id = b.id
  WHERE n.user_id = ?
    AND (
      n.room_code IS NULL
      OR ? IN (cr.owner_id, cr.customer_id)
    )
  ORDER BY n.created_at DESC, n.id DESC
`;

  db.query(sql, [userId, userId], (err, rows) => {
    if (err) {
      console.error("Fetch notifications error:", err);
      return res.json({ success: false, message: "Database error" });
    }

    return res.json({ success: true, notifications: rows || [] });
  });
});

app.delete("/api/notifications/:id", (req, res) => {
  const { id } = req.params;

  const sql = "DELETE FROM notifications WHERE id = ?";

  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error("Delete notification error:", err);
      return res.json({ success: false });
    }

    res.json({ success: true });
  });
});

app.patch("/api/notifications/:id/read", (req, res) => {
  const id = Number(req.params.id);

  if (!id) {
    return res.json({ success: false, message: "Invalid notification id" });
  }

  db.query(
    "UPDATE notifications SET is_read = 1 WHERE id = ?",
    [id],
    (err, result) => {
      if (err) {
        console.error("Mark read error:", err);
        return res.json({ success: false, message: "Database error" });
      }

      return res.json({
        success: true,
        message: "Notification marked as read",
        affectedRows: result.affectedRows,
      });
    },
  );
});

app.patch("/api/notifications/room/:roomCode/read", (req, res) => {
  const { roomCode } = req.params;
  const { userId } = req.body || {};

  if (!roomCode || !userId) {
    return res.json({
      success: false,
      message: "roomCode and userId are required",
    });
  }

  const sql = `
    UPDATE notifications
    SET is_read = 1
    WHERE room_code = ?
      AND user_id = ?
      AND is_read = 0
  `;

  db.query(sql, [roomCode, userId], (err, result) => {
    if (err) {
      console.error("Mark room notifications read error:", err);
      return res.json({ success: false, message: "Database error" });
    }

    return res.json({
      success: true,
      affectedRows: result.affectedRows,
    });
  });
});

app.patch("/api/notifications/mark-all/:userId", (req, res) => {
  const userId = Number(req.params.userId);

  if (!userId) {
    return res.json({ success: false, message: "Invalid user id" });
  }

  db.query(
    "UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0",
    [userId],
    (err, result) => {
      if (err) {
        console.error("Mark all read error:", err);
        return res.json({ success: false, message: "Database error" });
      }

      return res.json({
        success: true,
        message: "All notifications marked as read",
        affectedRows: result.affectedRows,
      });
    },
  );
});

app.patch("/api/chat/messages/:roomCode/seen", (req, res) => {
  const { roomCode } = req.params;
  const { viewerId } = req.body || {};

  if (!roomCode || !viewerId) {
    return res.json({
      success: false,
      message: "roomCode and viewerId are required",
    });
  }

  const sql = `
    UPDATE chat_messages
    SET is_seen = 1,
        seen_at = NOW()
    WHERE room_code = ?
      AND sender_id <> ?
      AND is_seen = 0
  `;

  db.query(sql, [roomCode, viewerId], (err, result) => {
    if (err) {
      console.error("Mark seen error:", err);
      return res.json({ success: false, message: "Database error" });
    }

    io.to(roomCode).emit("messages_seen", {
      roomCode,
      seenBy: viewerId,
    });

    res.json({
      success: true,
      affectedRows: result.affectedRows,
    });
  });
});

app.delete("/api/chat/messages/:roomCode", (req, res) => {
  const { roomCode } = req.params;
  const { requesterId } = req.body || {};

  if (!roomCode || !requesterId) {
    return res.json({
      success: false,
      message: "roomCode and requesterId are required",
    });
  }

  const roomSql = `
    SELECT owner_id, customer_id
    FROM chat_rooms
    WHERE room_code = ?
    LIMIT 1
  `;

  db.query(roomSql, [roomCode], (roomErr, roomRows) => {
    if (roomErr || !roomRows.length) {
      return res.json({ success: false, message: "Chat room not found" });
    }

    const room = roomRows[0];

    if (
      ![Number(room.owner_id), Number(room.customer_id)].includes(
        Number(requesterId),
      )
    ) {
      return res.json({ success: false, message: "Unauthorized" });
    }

    db.query(
      `DELETE FROM chat_messages WHERE room_code = ?`,
      [roomCode],
      (delErr) => {
        if (delErr) {
          console.error("Clear chat error:", delErr);
          return res.json({ success: false, message: "Database error" });
        }

        io.to(roomCode).emit("chat_cleared", { roomCode });

        return res.json({ success: true, message: "Chat cleared" });
      },
    );
  });
});

app.patch("/api/chat/room/:roomCode/status", (req, res) => {
  const { roomCode } = req.params;
  const { status, senderId } = req.body || {};

  if (!roomCode || !status) {
    return res.json({
      success: false,
      message: "roomCode and status are required",
    });
  }

  const allowed = ["Pending", "Accepted", "Rejected"];
  if (!allowed.includes(status)) {
    return res.json({ success: false, message: "Invalid status value" });
  }

  const getRoomSql = `
  SELECT room_code, customer_id, owner_id, booking_id, truck_ad_id,
         customer_accepted, owner_accepted, current_offer
  FROM chat_rooms
  WHERE room_code = ?
  LIMIT 1
`;

  db.query(getRoomSql, [roomCode], (err, rows) => {
    if (err) {
      console.error("Fetch chat room error:", err);
      return res.json({ success: false, message: "Database error" });
    }

    if (!rows.length) {
      return res.json({ success: false, message: "Chat room not found" });
    }

    const room = rows[0];

    if (status === "Accepted") {
      db.query(
        `
      UPDATE chat_rooms
      SET deal_status = 'Accepted',
          owner_accepted = 1,
          customer_accepted = 1
      WHERE room_code = ?
      `,
        [roomCode],
        (updateErr) => {
          if (updateErr) {
            console.error("Update chat room status error:", updateErr);
            return res.json({ success: false, message: "Database error" });
          }

          const finalPrice = Number(room.current_offer) || 0;

          db.query(
            "UPDATE bookings SET status = 'Approved', price = ? WHERE id = ?",
            [finalPrice, room.booking_id],
            (bookingErr) => {
              if (bookingErr) {
                console.error("Update booking status error:", bookingErr);
                return res.json({ success: false, message: "Database error" });
              }

              const targetUserId =
                Number(senderId) === Number(room.owner_id)
                  ? room.customer_id
                  : room.owner_id;

              createNotification({
                user_id: targetUserId,
                sender_id: senderId || null,
                type: "approved",
                body: `Both parties approved the deal at ${finalPrice} SAR.`,
                room_code: room.room_code,
                booking_id: room.booking_id,
                truck_ad_id: room.truck_ad_id,
              });

              io.to(roomCode).emit("status_updated", {
                roomCode,
                status: "Accepted",
                acceptedBy: senderId,
              });

              return res.json({
                success: true,
                message: "Booking approved successfully",
              });
            },
          );
        },
      );

      return;
    }

    console.log("Fetched inserted notification rows:", rows);

    db.query(
      "UPDATE chat_rooms SET deal_status = ? WHERE room_code = ?",
      [status, roomCode],
      (updateErr) => {
        if (updateErr) {
          console.error("Update chat room status error:", updateErr);
          return res.json({ success: false, message: "Database error" });
        }

        const targetUserId =
          Number(senderId) === Number(room.owner_id)
            ? room.customer_id
            : room.owner_id;

        createNotification({
          user_id: targetUserId,
          sender_id: senderId || null,
          type: status === "Accepted" ? "approved" : "message",
          body:
            status === "Accepted"
              ? "Your negotiation has been accepted."
              : "Your negotiation has been rejected.",
          room_code: room.room_code,
          booking_id: room.booking_id,
          truck_ad_id: room.truck_ad_id,
        });

        io.to(roomCode).emit("status_updated", { roomCode, status });

        return res.json({
          success: true,
          message: "Chat room status updated",
        });
      },
    );
  });
});

/* =========================================================
   3. CHANGE app.listen TO server.listen
   ========================================================= */
const PORT = process.env.PORT || 3001;

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
