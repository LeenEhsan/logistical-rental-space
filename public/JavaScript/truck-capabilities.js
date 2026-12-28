/* LRS truck-side categories, capabilities and existing load. No automatic safety approval. */
function lrsInitTruckCapabilities() {
  const root=document.getElementById('lrsAcceptedList');
  if (!root) return;
  const special=new Set(['dangerous','chemicals','liquids','medical','special']);
  for (const [key, subs] of Object.entries(LRS_CARGO_CATEGORIES)) {
    const item=document.createElement('div'); item.className='lrs-accepted-item'; item.dataset.category=key;
    const head=document.createElement('label'); head.className='lrs-accepted-head';
    const check=document.createElement('input'); check.type='checkbox';check.className='lrs-accepted-check';check.value=key;
    const label=document.createElement('span');label.textContent=LRS_CARGO_LABELS[key];
    head.append(check,label);item.append(head);
    const details=document.createElement('div');details.className='lrs-accepted-details';details.hidden=true;
    const helper=document.createElement('p');helper.className='lrs-help';helper.textContent='Accepted subcategories (select all that apply):';details.append(helper);
    const grid=document.createElement('div');grid.className='lrs-subtype-grid';
    for (const sub of subs) {
      const subLabel=document.createElement('label');const subCheck=document.createElement('input');subCheck.type='checkbox';subCheck.className='lrs-subtype-check';subCheck.value=sub;
      subLabel.append(subCheck,document.createTextNode(' '+sub));grid.append(subLabel);
    }
    details.append(grid);
    if(key==='other'){
      grid.hidden=true;
      const custom=document.createElement('div');custom.className='field-group';
      const customLabel=document.createElement('label');customLabel.textContent='Specify accepted goods type *';
      const customInput=document.createElement('input');customInput.className='lrs-other-accepted';customInput.maxLength=120;customInput.placeholder='e.g. Musical Instruments';
      custom.append(customLabel,customInput);details.append(custom);
    }
    if(special.has(key)){const warning=document.createElement('p');warning.className='lrs-regulated-note';warning.textContent='Requires manual verification of the vehicle, documentation and cargo compatibility.';details.append(warning);}
    check.addEventListener('change',()=>{details.hidden=!check.checked;});
    item.append(details);root.append(item);
  }
  const cool=document.getElementById('lrsHasRefrigeration');
  cool.addEventListener('change',()=>{document.getElementById('lrsTruckTempWrap').hidden=!cool.checked;});
  document.getElementById('lrsAddCurrentCargo').addEventListener('click',()=>lrsAddCurrentCargoRow());
}
function lrsAddCurrentCargoRow() {
 const list=document.getElementById('lrsCurrentCargoList');const row=document.createElement('div');row.className='lrs-current-cargo';
 const title=document.createElement('div');title.className='lrs-current-title';const heading=document.createElement('strong');heading.textContent='Loaded cargo';
 const remove=document.createElement('button');remove.type='button';remove.textContent='Remove';remove.className='lrs-remove-cargo';remove.addEventListener('click',()=>row.remove());title.append(heading,remove);row.append(title);
 const grid=document.createElement('div');grid.className='lrs-cargo-grid';
 const make=(label,el)=>{const box=document.createElement('div');box.className='field-group';const lbl=document.createElement('label');lbl.textContent=label;box.append(lbl,el);grid.append(box);return el;};
 const category=document.createElement('select');category.className='lrs-loaded-category';category.add(new Option('Select category',''));
 Object.keys(LRS_CARGO_CATEGORIES).forEach(k=>category.add(new Option(LRS_CARGO_LABELS[k],k)));make('Category *',category);
 const sub=document.createElement('select');sub.className='lrs-loaded-subcategory';sub.add(new Option('Select subcategory',''));make('Subcategory *',sub);
 category.addEventListener('change',()=>{sub.replaceChildren(new Option('Select subcategory',''));(LRS_CARGO_CATEGORIES[category.value]||[]).forEach(v=>sub.add(new Option(v,v)));});
 const otherBox=document.createElement('div');otherBox.className='field-group';otherBox.hidden=true;const otherLabel=document.createElement('label');otherLabel.textContent='Specify goods type *';const otherInput=document.createElement('input');otherInput.className='lrs-loaded-other';otherInput.maxLength=120;otherInput.placeholder='Describe goods';otherBox.append(otherLabel,otherInput);grid.append(otherBox);category.addEventListener('change',()=>{otherBox.hidden=category.value!=='other';otherInput.value='';});
 const weight=document.createElement('input');weight.type='number';weight.min='0.01';weight.step='any';weight.className='lrs-loaded-weight';make('Weight (kg) *',weight);
 const volume=document.createElement('input');volume.type='number';volume.min='0.01';volume.step='any';volume.className='lrs-loaded-volume';make('Volume (m³) *',volume);
 const note=document.createElement('input');note.maxLength=300;note.className='lrs-loaded-note';note.placeholder='Temperature, separation or handling notes';make('Handling / temperature notes',note);
 row.append(grid);list.append(row);
}
function lrsReadTruckDetails(){
 const val=id=>document.getElementById(id).value.trim();
 return {
  capabilities:{refrigeration:document.getElementById('lrsHasRefrigeration').checked,partitions:document.getElementById('lrsHasPartitions').checked,lift:document.getElementById('lrsHasLift').checked,restraints:document.getElementById('lrsHasRestraints').checked,temperature_min:val('lrsTruckTempMin'),temperature_max:val('lrsTruckTempMax'),compartments:Number(val('lrsCompartments')),equipment_notes:val('lrsEquipmentNotes')},
  accepted_categories:[...document.querySelectorAll('.lrs-accepted-item')].filter(el=>el.querySelector('.lrs-accepted-check').checked).map(el=>({category:el.dataset.category,subcategories:el.dataset.category==='other'?[el.querySelector('.lrs-other-accepted').value.trim()]:[...el.querySelectorAll('.lrs-subtype-check:checked')].map(c=>c.value)})),
  current_cargo:[...document.querySelectorAll('.lrs-current-cargo')].map(el=>({category:el.querySelector('.lrs-loaded-category').value,subcategory:el.querySelector('.lrs-loaded-category').value==='other'?el.querySelector('.lrs-loaded-other').value.trim():el.querySelector('.lrs-loaded-subcategory').value,weight:Number(el.querySelector('.lrs-loaded-weight').value),volume:Number(el.querySelector('.lrs-loaded-volume').value),notes:el.querySelector('.lrs-loaded-note').value.trim()}))
 };
}
function lrsValidateTruckDetails(d){
 if(!d.accepted_categories.length)return 'Select at least one accepted goods category.';
 if(d.accepted_categories.some(c=>!c.subcategories.length||c.subcategories.some(x=>!x||x.length>120)))return 'Choose at least one subcategory for each accepted category.';
 if(!Number.isInteger(d.capabilities.compartments)||d.capabilities.compartments<1||d.capabilities.compartments>20)return 'Enter a valid number of compartments (1–20).';
 if(d.capabilities.refrigeration){const a=d.capabilities.temperature_min,b=d.capabilities.temperature_max;if(a===''||b===''||!Number.isFinite(Number(a))||!Number.isFinite(Number(b))||Number(a)>Number(b))return 'Enter a valid supported temperature range.';}
 for(const c of d.current_cargo){if(!c.category||!c.subcategory||!Number.isFinite(c.weight)||c.weight<=0||!Number.isFinite(c.volume)||c.volume<=0)return 'Complete category, subcategory, weight and volume for each current cargo item.';}
 return null;
}
