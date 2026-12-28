/* LRS cargo classification: commercial category is not a legal dangerous-goods classification. */
const LRS_CARGO_CATEGORIES = {
  "general": [
    "Clothing",
    "Furniture",
    "Household Goods",
    "Retail Goods"
  ],
  "electronics": [
    "Computers",
    "Home Appliances",
    "Sensitive Electronics",
    "Batteries"
  ],
  "food": [
    "Dry Food",
    "Fresh Food",
    "Chilled Food",
    "Frozen Food"
  ],
  "medical": [
    "Medicines",
    "Temperature-sensitive Medicines",
    "Medical Devices"
  ],
  "agriculture": [
    "Grains",
    "Crops",
    "Plants",
    "Animal Feed"
  ],
  "construction": [
    "Steel",
    "Cement",
    "Wood",
    "Glass",
    "Ceramics"
  ],
  "equipment": [
    "Industrial Machinery",
    "Generators",
    "Heavy Machinery"
  ],
  "liquids": [
    "Non-hazardous Liquids",
    "Bulk Liquids",
    "Compressed Gases"
  ],
  "chemicals": [
    "Non-hazardous Chemicals",
    "Corrosives",
    "Toxic Chemicals",
    "Oxidizers"
  ],
  "dangerous": [
    "Flammable",
    "Explosives",
    "Radioactive",
    "Other Regulated Goods"
  ],
  "vehicles": [
    "Cars",
    "Motorcycles",
    "Mobile Equipment"
  ],
  "special": [
    "Oversized",
    "Fragile",
    "High-value",
    "Live Animals"
  ],
  "other": [
    "Other"
  ]
};
const LRS_CARGO_LABELS = {general:'General Goods',electronics:'Electronics',food:'Food Products',medical:'Pharmaceuticals & Medical',agriculture:'Agricultural Goods',construction:'Construction Materials',equipment:'Heavy Equipment',liquids:'Liquids & Gases',chemicals:'Chemicals',dangerous:'Dangerous Goods',vehicles:'Vehicles',special:'Special Cargo',other:'Other'};
function lrsInitCargoForm(kind) {
 const category=document.getElementById('lrsCargoCategory'), sub=document.getElementById('goodsSubcategory'), group=document.getElementById('subcategoryGroup');
 if(!category||!sub||!group)return;
 const panel=document.getElementById('lrsCargoExtras');
 const goodsCheckboxes=[...document.querySelectorAll('input[name="good_type"],input[name="accepted_goods"]')];
 function refresh(){
  const key=category.value; group.hidden=!key; sub.replaceChildren(new Option('Select subcategory',''));
  (LRS_CARGO_CATEGORIES[key]||[]).forEach(s=>sub.add(new Option(s,s)));
  const regulated=['dangerous','chemicals','liquids','electronics','medical','special'].includes(key);
  panel.hidden=!key;
  document.getElementById('lrsTemperatureFields').hidden=!['food','medical'].includes(key);
  document.getElementById('lrsHazardFields').hidden=!regulated;
  document.getElementById('lrsComplianceWarning').hidden=!regulated;
 }
 category.addEventListener('change',refresh); refresh();
 // Legacy checkboxes remain functional for old pages and old APIs.
 if(kind==='request'){
  goodsCheckboxes.forEach(cb=>cb.addEventListener('change',()=>{
   if(cb.checked && LRS_CARGO_CATEGORIES[cb.value]){category.value=cb.value;refresh();}
  }));
 }
}
function lrsReadCargo(){
 const get=id=>document.getElementById(id)?.value?.trim()||'';
 return {category:get('lrsCargoCategory'),subcategory:get('goodsSubcategory'),description:get('lrsCargoDescription'),temperature_min:get('lrsTempMin'),temperature_max:get('lrsTempMax'),hazard_status:get('lrsHazardStatus'),un_number:get('lrsUNNumber'),handling:get('lrsHandling')};
}
function lrsValidateCargo(c){
 if(!c.category||!c.subcategory)return 'Select a goods category and subcategory.';
 if(['food','medical'].includes(c.category) && ((c.temperature_min&&!c.temperature_max)||(!c.temperature_min&&c.temperature_max)))return 'Enter both minimum and maximum temperatures, or leave both blank.';
 if(c.temperature_min!==''&&c.temperature_max!==''&&Number(c.temperature_min)>Number(c.temperature_max))return 'Minimum temperature must not exceed maximum temperature.';
 return null;
}
