    const NAV = [
      ["overview","Overview"],["shop","Shop Catalog"],["nfc","NFC Design Requests"],["auramenu","AuraMenu Requests"],["quicksite","QuickSite Requests"],["global-pricing","Global Pricing"],["pricing","Legacy Pricing"],["packages","Packages"],["services","Services"],["portfolio","Portfolio"],
      ["clients","Clients"],["orders","NFC / QR Orders"],["invoices","Invoices"],["subscriptions","Subscriptions"],["expenses","Expenses"],["analytics","Analytics"],["ai","AI Employee"],["team","Team & Access","owner"],["staff","Employee Dashboards","owner"],["audit","Security Log","owner"]
    ];

    // Grouped primary navigation; legacy routes remain available and unchanged.
    NAV.push(["operations","Operations Center"],["requests","Projects & Orders"],["finance","Finance"],["catalog","Services & Pricing"],["settingsgroup","Settings"]);
    const MAIN_NAV = [
      ["overview","▦","Dashboard"],["clients","♙","CRM"],
      ["requests","▣","Projects & Orders"],["operations","▥","Operations"],["finance","◫","Finance"],
      ["ai","✦","Auri AI"],["catalog","◈","Services & Pricing"],
      ["settingsgroup","⚙","Settings"]
    ];
    const SUB_NAV = {
      requests:["nfc","auramenu","quicksite","aurapops","orders","menuaccess"],
      finance:["invoices","subscriptions","expenses","analytics"],
      catalog:["global-pricing","pricing","packages","services","portfolio","shop"],
      settingsgroup:["team","staff","audit","workspace"]
    };
    const primaryView = view => Object.keys(SUB_NAV).find(key=>SUB_NAV[key].includes(view)) || view;
    const RESOURCE = {
      packages:{title:"Packages",subtitle:"Edit the monthly and weekly packages shown on the public website.",columns:[["name","Package"],["monthly_price","Monthly","money"],["weekly_price","Weekly","money"],["active","Visible","bool"]],fields:[
        ["name","Name","text",true],["description","Description","textarea",true],["monthly_price","Monthly price (TL)","number",true],["weekly_price","Weekly price (TL)","number",true],["features","Features — one per line","list",false],["featured","Featured package","checkbox",false],["active","Visible on website","checkbox",false],["sort_order","Order","number",false]
      ]},
      services:{title:"Services",subtitle:"Manage the service cards on the public Services page.",columns:[["name","Service"],["icon","Icon"],["active","Visible","bool"],["sort_order","Order"]],fields:[
        ["icon","Icon","text",false],["name","Name","text",true],["description","Description","textarea",true],["tags","Tags — one per line","list",false],["active","Visible on website","checkbox",false],["sort_order","Order","number",false]
      ]},
      portfolio:{title:"Portfolio",subtitle:"Publish, edit or hide client projects without touching HTML.",columns:[["title","Project"],["type","Type"],["url","Live URL","link"],["active","Visible","bool"]],fields:[
        ["title","Project title","text",true],["slug","Short slug","text",false],["type","Project type","text",false],["description","Description","textarea",true],["image","Image filename or URL","text",false],["url","Live website URL","url",false],["tags","Tags — one per line","list",false],["active","Visible on website","checkbox",false],["sort_order","Order","number",false]
      ]},
      clients:{title:"Clients",subtitle:"Simple CRM for leads and active AuraDigital clients.",columns:[["name","Contact"],["company","Company"],["service","Service"],["status","Status","status"],["renewal_date","Renewal"]],fields:[
        ["name","Contact name","text",true],["company","Company","text",false],["email","Email","email",false],["phone","Phone","text",false],["service","Service","text",false],["status","Status","select",true,["lead","active","paused","closed"]],["renewal_date","Renewal date","date",false],["notes","Notes","textarea",false]
      ]},
      orders:{title:"NFC / QR Orders",subtitle:"Track physical NFC cards, QR menus, websites and other jobs.",columns:[["client_id","Client","client"],["type","Type"],["quantity","Qty"],["amount","Amount","money"],["status","Status","status"],["due_date","Due"]],fields:[
        ["client_id","Client","client",false],["type","Order type","select",true,["NFC","QR Menu","Website","Digital Marketing","Other"]],["quantity","Quantity","number",true],["amount","Total amount (TL)","number",true],["status","Status","select",true,["new","in-progress","ready","completed","cancelled"]],["due_date","Due date","date",false],["notes","Notes","textarea",false]
      ]},
      invoices:{title:"Invoices",subtitle:"Track what has been billed, paid and still outstanding.",columns:[["invoice_number","Invoice"],["client_id","Client","client"],["amount","Amount","money"],["status","Status","status"],["due_date","Due"]],fields:[
        ["client_id","Client","client",false],["invoice_number","Invoice number","text",true],["amount","Amount (TL)","number",true],["status","Status","select",true,["draft","sent","paid","overdue","cancelled"]],["due_date","Due date","date",false],["notes","Notes","textarea",false]
      ]},
      subscriptions:{title:"Subscriptions",subtitle:"Track recurring AuraDigital retainers and next billing dates.",columns:[["client_id","Client","client"],["plan","Plan"],["amount","Amount","money"],["interval","Interval"],["status","Status","status"],["next_billing_date","Next billing"]],fields:[
        ["client_id","Client","client",false],["plan","Plan","text",true],["amount","Recurring amount (TL)","number",true],["interval","Billing interval","select",true,["monthly","weekly"]],["status","Status","select",true,["active","paused","cancelled"]],["next_billing_date","Next billing date","date",false]
      ]},
      expenses:{title:"Expenses",subtitle:"Record business expenses so dashboard profit stays meaningful.",columns:[["date","Date"],["category","Category"],["description","Description"],["amount","Amount","money"]],fields:[
        ["date","Date","date",true],["category","Category","select",true,["Tools","Hosting","Advertising","Production","Freelancer","Office","Tax / Accounting","Other"]],["description","Description","text",true],["amount","Amount (TL)","number",true],["notes","Notes","textarea",false]
      ]}
    };

    const PRICE_FIELDS = [
      ["nfc_price","NFC Card","Standard card price"],["auramenu_self_price","AuraMenu Self-build","Customer builds the menu"],["qr_menu_price","AuraMenu Managed","AuraDigital builds the menu"],["web_single_price","1-page Website","Starting price"],["web_multi_price","Multi-page Website","Starting price"],["web_dynamic_price","Dynamic Website","Starting price"]
    ];

    const state={view:"overview",clients:[],editing:null,user:null};
    const $=(id)=>document.getElementById(id);
    const esc=(value)=>String(value??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;");
    const safeLink=(value)=>/^https?:\/\//i.test(String(value||"").trim())?String(value).trim():"";
    const money=(value)=>new Intl.NumberFormat("tr-TR",{maximumFractionDigits:0}).format(Number(value||0))+" TL";
    const canWrite=()=>state.user&&state.user.role!=="viewer";
    const visibleNav=()=>NAV.filter(([id, ,role])=>(!["ai","global-pricing"].includes(id)||["owner","manager"].includes(state.user?.role))&&(!role||state.user?.role===role));

    async function api(path,options={}){
      const response=await fetch(path,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});
      const data=response.status===204?{}:await response.json().catch(()=>({}));
      if(!response.ok){const error=new Error(data.error||"Request failed.");error.status=response.status;throw error}return data;
    }

    function buildNav(){
      const access = new Set(visibleNav().map(([id])=>id));
      const nav = MAIN_NAV.filter(([id])=>access.has(id));
      const active = primaryView(state.view);
      $("sideNav").innerHTML = nav.map(([id,icon,label])=>`<button class="nav-item${id===active?" active":""}" data-view="${id}"><span aria-hidden="true" style="display:inline-grid;place-items:center;min-width:20px;font-size:18px">${esc(icon)}</span><span>${esc(label)}</span></button>`).join("");
      $("mobileNav").innerHTML = nav.map(([id,,label])=>`<option value="${id}">${esc(label)}</option>`).join("");
      $("mobileNav").value = active;
      document.querySelectorAll("#sideNav [data-view]").forEach(btn=>btn.addEventListener("click",()=>openView(btn.dataset.view)));
    }
    function applyReadOnlyUi(){if(canWrite())return;document.querySelectorAll("#content button").forEach(button=>{if(!(button.closest(".cc-root")&&button.matches("[data-destination],[data-open],[data-filter],[data-ops-tab]"))&&!button.matches("[data-nfc-details],[data-menu-details]")){button.disabled=true;button.title="Read-only account"}})}

    async function checkSession(){try{const session=await api("/api/admin/session");if(session.authenticated){state.user=session.user;return showDashboard()}}catch(_){}state.user=null;$("loginView").classList.remove("hidden");$("dashboardView").classList.add("hidden")}
    async function showDashboard(){$("loginView").classList.add("hidden");$("dashboardView").classList.remove("hidden");$("currentUser").innerHTML=`<strong>${esc(state.user?.displayName||state.user?.username||"")}</strong><span>${esc(state.user?.role||"")}</span>`;buildNav();const requested=location.hash.slice(1);await openView(visibleNav().some(([id])=>id===requested)?requested:"overview")}

    async function openView(view){if(!visibleNav().some(([id])=>id===view))view="overview";state.view=view;location.hash=view==="overview"?"":view;buildNav();const meta=RESOURCE[view];$("pageTitle").textContent=meta?.title||({"global-pricing":"Global Pricing",overview:"Overview",nfc:"NFC Design Requests",auramenu:"AuraMenu Requests",quicksite:"QuickSite Requests",pricing:"Pricing",analytics:"Analytics",team:"Team & Access",audit:"Security Log"}[view]||view);$("pageSubtitle").textContent=meta?.subtitle||({overview:"Your business at a glance.",nfc:"Review colors and card details, confirm payment, then approve production.",auramenu:"Verify payment, review the requested menu and approve publishing.",quicksite:"Review customer websites, confirm payment and approve publishing.",pricing:"Control all public starting prices from one place.",analytics:"Privacy-friendly aggregate website traffic for the last 30 days.",team:"Individual accounts, roles and revocable access.",audit:"Recent administrator sign-ins and data changes."}[view]||"");$("content").innerHTML='<section class="panel"><p>Loading…</p></section>';
      try{if(view==="overview")await renderOverview();else if(["requests","finance","catalog","settingsgroup"].includes(view))await window.AuraControl.group({root:$("content"),api,go:openView,view,user:state.user});else if(view==="nfc")await renderNfc();else if(view==="auramenu")await renderAuraMenu();else if(view==="quicksite")await renderQuickSite();else if(view==="global-pricing")await (await import("./global-pricing.js")).renderGlobalPricing($("content"),api);else if(view==="shop")await (await import("./shop-panel.js")).renderShopPanel($("content"),api);else if(view==="pricing")await renderPricing();else if(view==="ai")await (await import("./ai-panel.js")).renderAiPanel($("content"),api);else if(view==="analytics")await renderAnalytics();else if(view==="operations")await window.AuraOps.render({root:$("content"),api,user:state.user,go:openView});else if(view==="staff")await window.AuraStaff.render({root:$("content"),api,user:state.user,go:openView});else if(view==="team")await renderTeam();else if(view==="audit")await renderAudit();else await renderResource(view);applyReadOnlyUi()}catch(error){if(error.status===401)return checkSession();$("content").innerHTML=`<section class="panel"><div class="notice error">${esc(error.message)}</div></section>`}}

    async function renderOverview(){
      if(window.AuraControl) return window.AuraControl.overview({root:$("content"),api,go:openView,user:state.user});
      $("content").innerHTML='<section class="panel"><p>The dashboard interface is unavailable. Reload to try again.</p></section>';
    }

    async function renderPricing(){const data=await api("/api/admin/settings");const map=Object.fromEntries((data.settings||[]).map(item=>[item.key,item.value]));$("content").innerHTML=`<section class="panel"><div class="panel-head"><div><h2>Public starting prices</h2><p>These values are used by the live NFC, QR Menu and website pricing areas.</p></div><span class="status">Live settings</span></div><div class="pricing-form">${PRICE_FIELDS.map(([key,label,help])=>`<label>${esc(label)} (TL)<small>${esc(help)}</small><input type="number" min="0" step="1" data-price-key="${key}" value="${esc(map[key]||0)}" ${canWrite()?"":"disabled"}></label>`).join("")}<div class="wide-actions">${canWrite()?'<button id="savePrices" class="btn btn-dark">Save all prices</button>':'<span class="pill">Read-only access</span>'}<span id="priceNotice" class="notice"></span></div></div></section>`;if(canWrite())$("savePrices").addEventListener("click",savePrices)}

    async function savePrices(){const button=$("savePrices"),notice=$("priceNotice");button.disabled=true;notice.className="notice";notice.textContent="Saving…";try{await Promise.all([...document.querySelectorAll("[data-price-key]")].map(input=>api("/api/admin/settings/"+input.dataset.priceKey,{method:"PUT",body:JSON.stringify({value:input.value})})));notice.className="notice success";notice.textContent="Saved. Public pages will reflect the new prices."}catch(error){notice.className="notice error";notice.textContent=error.message}finally{button.disabled=false}}

    async function ensureClients(){const data=await api("/api/admin/clients");state.clients=data.items||[]}

    async function renderResource(resource){const config=RESOURCE[resource];if(["orders","invoices","subscriptions"].includes(resource)||resource==="clients")await ensureClients();const data=resource==="clients"?{items:state.clients}:await api("/api/admin/"+resource);const items=data.items||[];const head=config.columns.map(([,label])=>`<th>${esc(label)}</th>`).join("");const actions=canWrite();const rows=items.map(item=>`<tr>${config.columns.map(col=>`<td>${formatCell(item,col)}</td>`).join("")}${actions?`<td><div class="row-actions"><button class="btn btn-light btn-sm" data-edit="${item.id}">Edit</button><button class="btn btn-danger btn-sm" data-delete="${item.id}">Delete</button></div></td>`:""}</tr>`).join("");$("content").innerHTML=`<section class="panel"><div class="panel-head"><div><h2>${esc(config.title)}</h2><p>${esc(config.subtitle)}</p></div>${actions?'<button id="addItem" class="btn btn-dark">+ Add</button>':'<span class="pill">Read-only access</span>'}</div>${items.length?`<div class="table-wrap"><table class="data-table"><thead><tr>${head}${actions?"<th></th>":""}</tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty">No records yet.</div>'}</section>`;if(actions){$("addItem").addEventListener("click",()=>openEditor(resource,null));document.querySelectorAll("[data-edit]").forEach(btn=>btn.addEventListener("click",()=>openEditor(resource,items.find(x=>String(x.id)===btn.dataset.edit))));document.querySelectorAll("[data-delete]").forEach(btn=>btn.addEventListener("click",()=>deleteItem(resource,btn.dataset.delete)))}}

    function formatCell(item,[key,,format]){const value=item[key];if(format==="money")return esc(money(value));if(format==="bool")return `<span class="pill ${Number(value)?"ok":""}">${Number(value)?"Yes":"No"}</span>`;if(format==="status")return `<span class="pill ${["active","paid","completed","ready"].includes(String(value))?"ok":"warn"}">${esc(value||"—")}</span>`;if(format==="client"){const client=state.clients.find(c=>Number(c.id)===Number(value));return esc(client?(client.company||client.name):value?"#"+value:"—")}if(format==="link"){const href=safeLink(value);return href?`<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">Open ↗</a>`:"—"}return esc(String(value??"—").length>52?String(value).slice(0,52)+"…":value??"—")}

    function openEditor(resource,item){state.editing={resource,item};const config=RESOURCE[resource];$("modalTitle").textContent=(item?"Edit ":"Add ")+config.title.replace(/s$/,"" );$("modalForm").innerHTML=config.fields.map(field=>fieldHtml(field,item)).join("")+`<div class="modal-actions"><button type="button" id="cancelModal" class="btn btn-light">Cancel</button><button class="btn btn-dark" type="submit">${item?"Save changes":"Create"}</button></div>`;$("modal").classList.remove("hidden");$("modal").setAttribute("aria-hidden","false");$("cancelModal").addEventListener("click",closeModal)}

    function fieldHtml([key,label,type,required,options],item){const value=item?.[key];const req=required?" required":"";const span=["textarea","list"].includes(type)?" span-2":"";if(type==="checkbox")return `<label class="${span}">${esc(label)}<span class="check"><input name="${key}" type="checkbox" ${item?Number(value)!==0:"active"===key?"checked":""}> Enabled</span></label>`;if(type==="textarea"||type==="list")return `<label class="${span}">${esc(label)}<textarea name="${key}"${req}>${esc(type==="list"?(Array.isArray(value)?value.join("\n"):""):value||"")}</textarea></label>`;if(type==="select")return `<label>${esc(label)}<select name="${key}"${req}>${(options||[]).map(option=>`<option value="${esc(option)}" ${String(value??options[0])===String(option)?"selected":""}>${esc(option)}</option>`).join("")}</select></label>`;if(type==="client")return `<label>${esc(label)}<select name="${key}"><option value="">No client</option>${state.clients.map(c=>`<option value="${c.id}" ${Number(value)===Number(c.id)?"selected":""}>${esc(c.company||c.name)}</option>`).join("")}</select></label>`;return `<label>${esc(label)}<input name="${key}" type="${type}" value="${esc(value??"")}"${type==="number"?' step="any" min="0"':""}${req}></label>`}

    async function saveEditor(event){event.preventDefault();const {resource,item}=state.editing;if(resource==="team")return saveTeamEditor(event,item);const config=RESOURCE[resource];const form=new FormData(event.currentTarget);const body={};for(const [key,,type] of config.fields){if(type==="checkbox")body[key]=event.currentTarget.elements[key].checked?1:0;else if(type==="list")body[key]=String(form.get(key)||"").split(/\n|,/).map(x=>x.trim()).filter(Boolean);else if(type==="number"||type==="client")body[key]=form.get(key)===""?null:Number(form.get(key));else body[key]=String(form.get(key)||"").trim()}const submit=event.currentTarget.querySelector("button[type=submit]");submit.disabled=true;try{await api("/api/admin/"+resource+(item?"/"+item.id:""),{method:item?"PUT":"POST",body:JSON.stringify(body)});closeModal();await openView(resource)}catch(error){alert(error.message)}finally{submit.disabled=false}}

    async function deleteItem(resource,id){if(!confirm("Delete this record?"))return;try{await api(`/api/admin/${resource}/${id}`,{method:"DELETE"});await openView(resource)}catch(error){alert(error.message)}}
    function closeModal(){$("modal").classList.add("hidden");$("modal").setAttribute("aria-hidden","true");state.editing=null}


async function renderNfc(){
  const data=await api("/api/admin/nfc");
  const items=data.requests||[];
  state.nfcRequests=items;
  const pending=items.filter(item=>item.status==="pending").length;
  const unpaid=items.filter(item=>item.paymentStatus!=="paid").length;
  const approved=items.filter(item=>item.status==="approved").length;
  const rows=items.map(item=>`<tr>
    <td><span class="request-state ${esc(item.status)}"><i></i>${esc(item.status)}</span></td>
    <td><strong>${esc(item.businessName)}</strong><small style="display:block;color:#6b7280">${esc(item.contactName)} · ${esc(item.contactPhone)}</small></td>
    <td>${item.cardType==="reviews"?"Google reviews":item.cardType==="menu"?"Digital menu":"Website"}<small style="display:block;color:#6b7280">${esc(item.quantity)} card${Number(item.quantity)===1?"":"s"} · ${esc(item.finish)}</small></td>
    <td><span class="pill ${item.paymentStatus==="paid"?"ok":"warn"}">${item.paymentStatus==="paid"?"Paid":"Unpaid"}</span></td>
    <td><div class="row-actions">
      <button class="btn btn-light btn-sm" data-nfc-details="${esc(item.id)}">Design details</button>
      ${item.studioOrder ? `<span class="pill">${esc(item.studioOrder.fulfillment)}</span>`
        : `<a class="btn btn-light btn-sm" href="/nfc-status?id=${encodeURIComponent(item.id)}" target="_blank" rel="noopener noreferrer">Customer status</a>`}
      <button class="btn btn-light btn-sm" data-nfc-pay="${esc(item.id)}">${item.paymentStatus==="paid"?"Mark unpaid":"Payment received"}</button>
      <button class="btn btn-dark btn-sm" data-nfc-approve="${esc(item.id)}" ${item.paymentStatus!=="paid"||item.status==="approved"?"disabled":""}>Approve → green</button>
      <button class="btn btn-danger btn-sm" data-nfc-reject="${esc(item.id)}">Request changes</button>
    </div></td>
  </tr>`).join("");
  $("content").innerHTML=`<div class="metrics">
    <div class="metric warn"><span>Red · pending</span><strong>${pending}</strong></div>
    <div class="metric warn"><span>Waiting payment</span><strong>${unpaid}</strong></div>
    <div class="metric good"><span>Green · approved</span><strong>${approved}</strong></div>
  </div>
  <section class="panel"><div class="panel-head"><div><h2>NFC card design requests</h2><p>Customers choose review, website or digital-menu NFC, size, design, quantity and delivery. Confirm payment before approving the design for production.</p></div><a class="btn btn-dark" href="/nfc-studio" target="_blank" rel="noopener noreferrer">Open NFC Studio ↗</a></div>
  ${items.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Status</th><th>Customer</th><th>Card</th><th>Payment</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty">No NFC design requests yet.</div>'}</section>`;
  document.querySelectorAll("[data-nfc-details]").forEach(button=>button.addEventListener("click",()=>showNfcDetails(items.find(item=>item.id===button.dataset.nfcDetails))));
  document.querySelectorAll("[data-nfc-pay]").forEach(button=>button.addEventListener("click",()=>{const item=items.find(value=>value.id===button.dataset.nfcPay);return updateNfc(item.id,{paymentStatus:item.paymentStatus==="paid"?"unpaid":"paid"})}));
  document.querySelectorAll("[data-nfc-approve]").forEach(button=>button.addEventListener("click",()=>updateNfc(button.dataset.nfcApprove,{status:"approved"})));
  document.querySelectorAll("[data-nfc-reject]").forEach(button=>button.addEventListener("click",()=>updateNfc(button.dataset.nfcReject,{status:"rejected"})));
}

function showNfcDetails(item){
  if(!item)return;
  const destination=safeLink(item.destinationUrl);
  const order = item.studioOrder;
  const next = { requested: "processing", processing: "shipped", shipped: "delivered" }[order?.fulfillment];
  const icon=item.cardType==="reviews"?"★":item.cardType==="menu"?"▦":"↗";
  $("modalTitle").textContent=item.businessName+" · NFC design";
  $("modalForm").innerHTML=`<div class="request-details span-2">
    <article class="nfc-admin-preview ${item.finish==="glossy"?"glossy":""}" style="--nfc-bg:${esc(item.backgroundColor)};--nfc-accent:${esc(item.accentColor)};--nfc-text:${esc(item.textColor)}">
      <div class="nfc-admin-top"><strong>${esc(item.businessName)}</strong><i>NFC )))</i></div>
      <div class="nfc-admin-main"><span>${icon}</span><h3>${esc(item.headline||item.businessName)}</h3><p>${esc(item.instructionText||"")}</p></div>
      <div class="nfc-admin-bottom"><strong>${item.cardType==="reviews"?"GOOGLE REVIEWS":item.cardType==="menu"?"DIGITAL MENU":"WEBSITE"}</strong><span>AURA NFC</span></div>
    </article>
    <dl>
      <div><dt>Purpose</dt><dd>${item.cardType==="reviews"?"Google reviews":item.cardType==="menu"?"Digital menu":"Website"}</dd></div><div><dt>Card language</dt><dd>${esc(item.cardLanguage)}</dd></div>
      <div><dt>Destination</dt><dd>${destination?`<a href="${esc(destination)}" target="_blank" rel="noopener noreferrer">${esc(destination)} ↗</a>`:"—"}</dd></div><div><dt>Quantity / finish</dt><dd>${esc(item.quantity)} · ${esc(item.finish)}</dd></div>
      <div><dt>Size / design</dt><dd>${esc(item.cardSize)} · ${esc(item.fontStyle)} · ${esc(item.layoutStyle)} · ${esc(item.cornerStyle)}</dd></div><div><dt>Delivery / total</dt><dd>${esc(item.deliveryMethod)} · ${esc(item.deliveryFee)} TL fee · ${esc(item.total)} TL total</dd></div>
      <div><dt>QR backup</dt><dd>${item.showQr?"Yes":"No"}</dd></div><div><dt>Colors</dt><dd>${esc(item.backgroundColor)} · ${esc(item.accentColor)} · ${esc(item.textColor)}</dd></div>
      <div><dt>Contact</dt><dd>${esc(item.contactName)} · ${esc(item.contactPhone)}</dd></div><div><dt>Email / city</dt><dd>${esc(item.email||"—")} · ${esc(item.city||"—")}</dd></div>
      <div><dt>Payment reference</dt><dd>${esc(item.paymentReference||"—")}</dd></div><div><dt>Created</dt><dd>${esc(new Date(item.createdAt).toLocaleString())}</dd></div>
      ${order ? `<div><dt>AuraMenu / product</dt><dd>${esc(order.menuId)} · ${esc(order.productId)}</dd></div>
        <div><dt>Delivery address / first table</dt><dd>${esc(order.deliveryAddress)} · ${esc(order.tableStart ?? "—")}</dd></div>` : ""}
      <div><dt>Customer notes</dt><dd>${esc(item.notes||"—")}</dd></div><div><dt>Status</dt><dd>${esc(item.status)} · ${esc(item.paymentStatus)}</dd></div>
    </dl>
    <label>Owner note<textarea id="nfcOwnerNote" maxlength="500">${esc(item.ownerNote||"")}</textarea></label>
  </div>
  <div class="modal-actions"><button type="button" id="saveNfcNote" class="btn btn-dark">Save note</button>
    ${next && item.status === "approved" && item.paymentStatus === "paid" ?
      `<button type="button" id="advanceNfc" class="btn btn-dark">Mark ${esc(next)}</button>` : ""}<button type="button" id="closeNfcDetails" class="btn btn-light">Close</button></div>`;
  state.editing=null;$("modal").classList.remove("hidden");$("modal").setAttribute("aria-hidden","false");
  $("advanceNfc")?.addEventListener("click", async () => {
    if (!confirm("Mark this Studio order as " + next + "?")) return;
    await updateNfc(item.id, { fulfillment: next });
    closeModal();
  });
  $("closeNfcDetails").addEventListener("click",closeModal);$("saveNfcNote").addEventListener("click",async()=>{await updateNfc(item.id,{ownerNote:$("nfcOwnerNote").value},false);closeModal();await renderNfc()});
}

async function updateNfc(id,patch,refresh=true){
  try{await api("/api/admin/nfc/"+encodeURIComponent(id),{method:"PATCH",body:JSON.stringify(patch)});if(refresh)await renderNfc()}
  catch(error){alert(error.message)}
}

async function renderAuraMenu(){
  const data=await api("/api/admin/auramenu");
  const items=data.requests||[];
  state.auraMenus=items;
  const pending=items.filter(item=>item.status==="pending").length;
  const unpaid=items.filter(item=>item.paymentStatus!=="paid").length;
  const live=items.filter(item=>item.live ?? item.status==="approved").length;
  const rows=items.map(item=>`<tr>
    <td><span class="request-state ${esc(item.status)}"><i></i>${esc(item.status)}</span></td>
    <td><strong>${esc(item.businessName)}</strong><small style="display:block;color:#6b7280">${esc(item.contactName)} · ${esc(item.contactPhone)}</small></td>
    <td>${esc(item.templateId)}<small style="display:block;color:#6b7280">auramenu.space/${esc(item.slug)}</small>${item.billing?`<small>${esc(item.billing.planName)} · ${esc(item.billing.amount)} TL · ${esc(item.billing.interval)}<br>Paid until: ${esc(item.billing.paidUntil ? new Date(item.billing.paidUntil).toLocaleDateString() : "Awaiting payment")}${item.billing.hostingAmount?"<br>Hosting: 200 TL / 6 months":""}</small>`:""}</td>
    <td><span class="pill ${item.paymentStatus==="paid"?"ok":"warn"}">${item.paymentStatus==="paid"?"Paid":"Unpaid"}</span></td>
    <td>${esc((item.categories||[]).length)} categories<small style="display:block;color:#6b7280">${esc((item.categories||[]).reduce((sum,category)=>sum+(category.items||[]).length,0))} products</small></td>
    <td><div class="row-actions">
      <button class="btn btn-light btn-sm" data-menu-details="${esc(item.id)}">Details</button>
      <a class="btn btn-light btn-sm" href="https://auramenu.space/status.html?id=${encodeURIComponent(item.id)}" target="_blank" rel="noopener noreferrer">Status</a>
      ${item.billing?.paidUntil?`<button class="btn btn-light btn-sm" data-menu-renew="${esc(item.id)}">Confirm ${esc(item.billing.dueAmount)} TL renewal</button>`:""}<button class="btn btn-light btn-sm" data-menu-pay="${esc(item.id)}">${item.paymentStatus==="paid"?"Mark unpaid":"Payment received"}</button>
      <button class="btn btn-dark btn-sm" data-menu-approve="${esc(item.id)}" ${item.paymentStatus!=="paid"||item.status==="approved"?"disabled":""}>Approve → green</button>
      <button class="btn btn-danger btn-sm" data-menu-reject="${esc(item.id)}">Request changes</button>
      ${item.status==="approved"?`<a class="btn btn-light btn-sm" href="https://auramenu.space/${encodeURIComponent(item.slug)}" target="_blank" rel="noopener noreferrer">Live ↗</a>`:""}
    </div></td>
  </tr>`).join("");
  $("content").innerHTML=`<div class="metrics">
    <div class="metric warn"><span>Red · pending</span><strong>${pending}</strong></div>
    <div class="metric warn"><span>Waiting payment</span><strong>${unpaid}</strong></div>
    <div class="metric good"><span>Green · published</span><strong>${live}</strong></div>
  </div>
  <section class="panel"><div class="panel-head"><div><h2>AuraMenu customer requests</h2><p>Requests start red. Confirm payment, inspect the menu, then approve it to publish the customer URL.</p></div><a class="btn btn-dark" href="https://auramenu.space" target="_blank" rel="noopener noreferrer">Open AuraMenu ↗</a></div>
  ${items.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Status</th><th>Customer</th><th>Menu</th><th>Payment</th><th>Content</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty">No AuraMenu requests yet.</div>'}</section>`;
  document.querySelectorAll("[data-menu-renew]").forEach(button=>button.addEventListener("click",()=>{const item=items.find(x=>x.id===button.dataset.menuRenew);if(confirm(`Confirm you received ${item.billing.dueAmount} TL for this renewal?`))return updateAuraMenu(item.id,{action:"renew",expectedPaidUntil:item.billing.paidUntil});}));
  document.querySelectorAll("[data-menu-details]").forEach(button=>button.addEventListener("click",()=>showAuraMenuDetails(items.find(item=>item.id===button.dataset.menuDetails))));
  document.querySelectorAll("[data-menu-pay]").forEach(button=>button.addEventListener("click",()=>{const item=items.find(value=>value.id===button.dataset.menuPay);return updateAuraMenu(item.id,{paymentStatus:item.paymentStatus==="paid"?"unpaid":"paid"})}));
  document.querySelectorAll("[data-menu-approve]").forEach(button=>button.addEventListener("click",()=>updateAuraMenu(button.dataset.menuApprove,{status:"approved"})));
  document.querySelectorAll("[data-menu-reject]").forEach(button=>button.addEventListener("click",()=>updateAuraMenu(button.dataset.menuReject,{status:"rejected"})));
}

function showAuraMenuDetails(item){
  if(!item)return;
  const categories=(item.categories||[]).map(category=>`<section class="request-category"><h3>${esc(category.emoji||"🍽️")} ${esc(category.name)}</h3><ul>${(category.items||[]).map(product=>`<li class="request-product">${product.imageUrl?`<img src="${esc(product.imageUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:`<span class="request-product-placeholder">${esc(category.emoji||"🍽️")}</span>`}<div><strong>${esc(product.name)}</strong><small>${esc(product.price||"—")} ${esc(item.currency)}${product.description?` · ${esc(product.description)}`:""}</small></div></li>`).join("")||"<li>No products</li>"}</ul></section>`).join("");
  $("modalTitle").textContent=item.businessName+" · AuraMenu request";
  $("modalForm").innerHTML=`<div class="request-details span-2"><dl>
    <div><dt>Requested URL</dt><dd>auramenu.space/${esc(item.slug)}</dd></div><div><dt>Template</dt><dd>${esc(item.templateId)}</dd></div>
    <div><dt>Menu language</dt><dd>${esc(item.menuLanguage)}</dd></div><div><dt>Created</dt><dd>${esc(new Date(item.createdAt).toLocaleString())}</dd></div>
    <div><dt>Contact</dt><dd>${esc(item.contactName)} · ${esc(item.contactPhone)}</dd></div><div><dt>Email</dt><dd>${esc(item.email||"—")}</dd></div>
    <div><dt>Business phone</dt><dd>${esc(item.businessPhone||"—")}</dd></div><div><dt>WhatsApp</dt><dd>${esc(item.whatsapp||"—")}</dd></div>
    <div><dt>Address</dt><dd>${esc(item.address||"—")}</dd></div><div><dt>Payment reference</dt><dd>${esc(item.paymentReference||"—")}</dd></div>
  </dl>${categories}<label>Owner note<textarea id="menuOwnerNote" maxlength="500">${esc(item.ownerNote||"")}</textarea></label></div>
  <div class="modal-actions"><button type="button" id="saveMenuNote" class="btn btn-dark">Save note</button><button type="button" id="closeMenuDetails" class="btn btn-light">Close</button></div>`;
  state.editing=null;$("modal").classList.remove("hidden");$("modal").setAttribute("aria-hidden","false");
  $("closeMenuDetails").addEventListener("click",closeModal);$("saveMenuNote").addEventListener("click",async()=>{await updateAuraMenu(item.id,{ownerNote:$("menuOwnerNote").value},false);closeModal();await renderAuraMenu()});
}

async function updateAuraMenu(id,patch,refresh=true){
  try{await api("/api/admin/auramenu/"+encodeURIComponent(id),{method:"PATCH",body:JSON.stringify(patch)});if(refresh)await renderAuraMenu()}
  catch(error){alert(error.message)}
}

async function renderQuickSite(){
  const data=await api("/api/admin/quicksite");
  const items=data.projects||[];
  const pending=items.filter(item=>item.status==="pending").length;
  const unpaid=items.filter(item=>item.paymentStatus!=="paid").length;
  const live=items.filter(item=>item.live ?? item.status==="approved").length;
  const rows=items.map(item=>`<tr>
    <td><strong>${esc(item.businessName)}</strong><small style="display:block;color:#6b7280">${esc(item.contactName)} · ${esc(item.email)}</small></td>
    <td>${esc(item.templateId)}<small style="display:block;color:#6b7280">/${esc(item.slug)}</small></td>
    <td><span class="pill ${item.paymentStatus==="paid"?"ok":"warn"}">${item.paymentStatus==="paid"?"Paid":"Unpaid"}</span></td>
    <td><span class="pill ${item.status==="approved"?"ok":"warn"}">${esc(item.status)}</span></td>
    <td><div class="row-actions">
      <a class="btn btn-light btn-sm" href="/quicksite/preview/${encodeURIComponent(item.id)}" target="_blank">Preview</a>
      <button class="btn btn-light btn-sm" data-quick-pay="${esc(item.id)}">${item.paymentStatus==="paid"?"Mark unpaid":"Payment received"}</button>
      <button class="btn btn-dark btn-sm" data-quick-approve="${esc(item.id)}" ${item.paymentStatus!=="paid"?"disabled":""}>Approve</button>
      <button class="btn btn-danger btn-sm" data-quick-reject="${esc(item.id)}">Request changes</button>
      ${item.status==="approved"?`<a class="btn btn-light btn-sm" href="/quicksite/${encodeURIComponent(item.slug)}" target="_blank">Live ↗</a>`:""}
    </div></td>
  </tr>`).join("");
  $("content").innerHTML=`<div class="metrics">
    <div class="metric"><span>New requests</span><strong>${pending}</strong></div>
    <div class="metric warn"><span>Waiting payment</span><strong>${unpaid}</strong></div>
    <div class="metric good"><span>Published</span><strong>${live}</strong></div>
  </div>
  <section class="panel"><div class="panel-head"><div><h2>QuickSite customer requests</h2><p>Every submitted website appears here before it can be published.</p></div><a class="btn btn-dark" href="/quicksite" target="_blank">Open QuickSite ↗</a></div>
  ${items.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Customer</th><th>Website</th><th>Payment</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty">No QuickSite requests yet.</div>'}</section>`;
  document.querySelectorAll("[data-quick-pay]").forEach(button=>button.addEventListener("click",()=>updateQuickSite(button.dataset.quickPay,{paymentStatus:button.textContent.includes("received")?"paid":"unpaid"})));
  document.querySelectorAll("[data-quick-approve]").forEach(button=>button.addEventListener("click",()=>updateQuickSite(button.dataset.quickApprove,{status:"approved"})));
  document.querySelectorAll("[data-quick-reject]").forEach(button=>button.addEventListener("click",()=>updateQuickSite(button.dataset.quickReject,{status:"rejected"})));
}

async function updateQuickSite(id,patch){
  try{await api("/api/admin/quicksite/"+encodeURIComponent(id),{method:"PATCH",body:JSON.stringify(patch)});await renderQuickSite()}
  catch(error){alert(error.message)}
}

    async function renderTeam(){const data=await api("/api/admin/users");const items=data.items||[];const rows=items.map(item=>`<tr><td><strong>${esc(item.displayName)}</strong><small style="display:block;color:#6b7280">@${esc(item.username)}</small></td><td><span class="pill ${item.role==="owner"?"ok":""}">${esc(item.role)}</span></td><td><span class="pill ${item.active?"ok":"warn"}">${item.active?"Active":"Disabled"}</span></td><td>${item.lastLoginAt?esc(new Date(item.lastLoginAt+"Z").toLocaleString()):"Never"}</td><td><button class="btn btn-light btn-sm" data-team-edit="${esc(item.id)}">Edit access</button></td></tr>`).join("");$("content").innerHTML=`<section class="panel"><div class="panel-head"><div><h2>Administrator accounts</h2><p>Use one account per person. Managers can edit business data; viewers cannot make changes; only owners manage access and security logs.</p></div><button id="addAdmin" class="btn btn-dark">+ Add account</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Person</th><th>Role</th><th>Status</th><th>Last login</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></section>`;$("addAdmin").addEventListener("click",()=>openTeamEditor(null));document.querySelectorAll("[data-team-edit]").forEach(button=>button.addEventListener("click",()=>openTeamEditor(items.find(item=>item.id===button.dataset.teamEdit))))}

    function openTeamEditor(item){state.editing={resource:"team",item};$("modalTitle").textContent=item?"Edit administrator":"Add administrator";$("modalForm").innerHTML=`${item?`<label>Username<input value="${esc(item.username)}" disabled></label>`:'<label>Username<input name="username" minlength="3" maxlength="64" pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,63}" autocomplete="off" required></label>'}<label>Display name<input name="displayName" minlength="2" maxlength="100" value="${esc(item?.displayName||"")}" required></label><label>Role<select name="role"><option value="viewer" ${item?.role==="viewer"?"selected":""}>Viewer · read only</option><option value="manager" ${item?.role==="manager"?"selected":""}>Manager · can edit</option><option value="owner" ${item?.role==="owner"?"selected":""}>Owner · full access</option></select></label>${item?`<label class="check"><input name="active" type="checkbox" ${item.active?"checked":""}> Active account</label>`:""}<label class="span-2">${item?"New password (leave blank to keep current)":"Temporary password"}<input name="password" type="password" minlength="12" maxlength="200" autocomplete="new-password" ${item?"":"required"}></label><div class="modal-actions"><button type="button" id="cancelModal" class="btn btn-light">Cancel</button><button type="submit" class="btn btn-dark">${item?"Save access":"Create account"}</button></div>`;$("modal").classList.remove("hidden");$("modal").setAttribute("aria-hidden","false");$("cancelModal").addEventListener("click",closeModal)}

    async function saveTeamEditor(event,item){const form=new FormData(event.currentTarget);const body={displayName:String(form.get("displayName")||"").trim(),role:String(form.get("role")||"viewer"),password:String(form.get("password")||"")};if(item)body.active=event.currentTarget.elements.active.checked;else body.username=String(form.get("username")||"").trim();if(item&&!body.password)delete body.password;const resetsCurrentSession=Boolean(item&&item.id===state.user?.id&&body.password);const submit=event.currentTarget.querySelector("button[type=submit]");submit.disabled=true;try{await api("/api/admin/users"+(item?"/"+encodeURIComponent(item.id):""),{method:item?"PATCH":"POST",body:JSON.stringify(body)});if(resetsCurrentSession)return location.reload();closeModal();await renderTeam()}catch(error){alert(error.message)}finally{submit.disabled=false}}

    async function renderAudit(){const data=await api("/api/admin/audit-logs");const items=data.items||[];const rows=items.map(item=>`<tr><td>${esc(new Date(item.createdAt+"Z").toLocaleString())}</td><td><strong>@${esc(item.username)}</strong></td><td><span class="pill">${esc(item.action)}</span></td><td>${esc(item.resource)}</td><td>${esc(item.targetId||"—")}</td><td><small>${esc(item.requestId||"—")}</small></td></tr>`).join("");$("content").innerHTML=`<section class="panel"><div class="panel-head"><div><h2>Administrator audit log</h2><p>Successful sign-ins, failed sign-ins and dashboard changes. No visitor IP addresses are stored.</p></div><span class="status">Last 150 events</span></div>${items.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Time</th><th>User</th><th>Action</th><th>Resource</th><th>Target</th><th>Request</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty">No security events yet.</div>'}</section>`}

    async function renderHubUsage(){try{const h=await api("/api/admin/hub-stats");const v=x=>x===null||x===undefined?"—":Number(x).toLocaleString();const pct=h.tasksTotal?Math.round(h.tasksDone/h.tasksTotal*100)+"%":"—";return `<section class="panel"><div class="panel-head"><div><h2>AuraHub usage</h2><p>Aggregate counts only · no customer lead or chat content</p></div></div><div class="metric-grid">${[["Accounts",v(h.accounts)],["Workspaces",v(h.workspaces)],["Finished onboarding",v(h.onboarded)],["Roadmap tasks done",pct],["Using the lead pipeline",v(h.pipelineWorkspaces)],["Leads logged (30 days)",v(h.leads30)],["People using Auri (30 days)",v(h.auriUsers30)],["Questions to Auri (30 days)",v(h.auriMessages30)],["Evidence waiting for review",v(h.pendingEvidence)]].map(([k,x])=>`<div class="metric"><span>${k}</span><strong>${x}</strong></div>`).join("")}</div></section>`;}catch(e){return "";}}
    async function renderAnalytics(){const data=await api("/api/admin/analytics");const daily=data.daily||[],pages=data.pages||[],events=data.events||[];const maxEvent=Math.max(1,...events.map(x=>Number(x.count||0)));const EVENT_LABELS={start_email:"Email started",start_path:"Path started",add_to_cart:"Added to cart",buy_now:"Buy now",checkout_sign_in:"Cart → sign in",checkout_continue:"Cart → pay",contact_sent:"Contact sent",contact_click:"Contact button",whatsapp:"WhatsApp",auri_open:"Auri opened",sale_bar:"Sale bar"};const maxDay=Math.max(1,...daily.map(x=>Number(x.views||0))),maxPage=Math.max(1,...pages.map(x=>Number(x.views||0)));$("content").innerHTML=`<div class="analytics-grid"><section class="panel"><div class="panel-head"><div><h2>Daily views</h2><p>Last 30 days · aggregate counts only</p></div></div>${daily.length?`<div class="chart">${daily.map(x=>barRow(x.date,x.views,maxDay)).join("")}</div>`:'<div class="empty">Traffic will appear here as visitors browse the site.</div>'}</section><section class="panel"><div class="panel-head"><div><h2>Top pages</h2><p>No visitor identity or IP data stored.</p></div></div>${pages.length?`<div class="chart">${pages.map(x=>barRow(x.path,x.views,maxPage)).join("")}</div>`:'<div class="empty">No page-view data yet.</div>'}</section><section class="panel"><div class="panel-head"><div><h2>Key actions</h2><p>Last 30 days · clicks that lead to customers</p></div></div>${events.length?`<div class="chart">${events.map(x=>barRow(EVENT_LABELS[x.name]||x.name,x.count,maxEvent)).join("")}</div>`:'<div class="empty">Actions will appear here as visitors use the site.</div>'}</section></div>`;const hub=await renderHubUsage();if(hub)$("content").insertAdjacentHTML("afterbegin",hub);}
    function barRow(label,value,max){return `<div class="bar-row"><span title="${esc(label)}">${esc(String(label).length>16?String(label).slice(0,15)+"…":label)}</span><div class="bar-track"><div class="bar" style="width:${Math.max(3,Math.round(Number(value||0)/max*100))}%"></div></div><strong>${esc(value)}</strong></div>`}

    $("loginForm").addEventListener("submit",async event=>{event.preventDefault();$("loginBtn").disabled=true;$("loginNotice").className="notice";$("loginNotice").textContent="Signing in…";try{const result=await api("/api/admin/login",{method:"POST",body:JSON.stringify({username:$("username").value,password:$("password").value})});state.user=result.user;$("password").value="";$("loginNotice").textContent="";await showDashboard()}catch(error){$("loginNotice").className="notice error";$("loginNotice").textContent=error.message}finally{$("loginBtn").disabled=false}});
    $("logoutBtn").addEventListener("click",async()=>{await api("/api/admin/logout",{method:"POST"}).catch(()=>{});location.reload()});
    $("mobileNav").addEventListener("change",event=>openView(event.target.value));$("modalClose").addEventListener("click",closeModal);$("modalForm").addEventListener("submit",saveEditor);$("modal").addEventListener("click",event=>{if(event.target===$("modal"))closeModal()});
    window.addEventListener("hashchange", () => {
      if (!state.user) return;
      const requested = location.hash.slice(1) || "overview";
      if (requested === state.view) return;
      // Resolve via the current (possibly wrapped) navigation function so
      // specialized CRM, AuraPops, and workspace routes remain operational.
      void openView(requested);
    });
    checkSession();
