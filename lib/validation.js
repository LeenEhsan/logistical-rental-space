// Input checks for signup, cargo and truck ads.
// Each function returns an error message, or null when the input is valid.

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

module.exports = { validateSignup, lrsCargoError, lrsValidateTruckPayload };
