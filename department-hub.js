/* ElectroMart brand-first department hub + Phase 55 Amazon-style filters/sort/polish. */
(function(){
var PARTS={printers:["Printers","Toner Cartridges","Printer Heads","Ink & Cables"],laptops:["Laptops","Laptop RAM","SSDs","Chargers/Accessories"],computers:["Desktops","RAM","Internal SSDs","PSUs","Peripherals"]};
var PRICE={all:[0,Infinity],u1000:[0,1000],'1k10k':[1000,10000],'10k40k':[10000,40000],over40k:[40000,Infinity]};
var PRICE_LABELS={all:'All Prices',u1000:'Under ₹1,000','1k10k':'₹1,000 – ₹10,000','10k40k':'₹10,000 – ₹40,000',over40k:'Above ₹40,000'};
function apiBase(){var c=window.__ELECTROMART_CONFIG__||{};return c.apiBaseUrl||c.PUBLIC_API_BASE_URL||(location.hostname==='127.0.0.1'||location.hostname==='localhost'?'http://localhost:4000/api':'/api');}
function price(p){return p.price||p.mrp||0;}function rupee(n){return '₹'+Number(n||0).toLocaleString('en-IN');}
function img(p){return p.image||p.img||p.imageUrl||p.thumbnail||'product-placeholder.svg';}
function rating(p){return Number(p.rating||p.stars||p.avgRating||0);}function inStock(p){return p.inStock!==false&&p.stock!==0;}
function deptMatch(p,dept){var s=((p.title||p.name||'')+' '+(p.category||'')).toLowerCase();if(dept==='printers')return /printer|toner|cartridge|ink/.test(s);if(dept==='laptops')return /laptop|notebook/.test(s);if(dept==='computers'&&/phone|smartphone|mobile/i.test(s))return false;return !/printer|laptop/.test(s);}
function normBrand(p){return window.EMCatalogBrands?window.EMCatalogBrands.normalizeBrand(p.brand,p.title||p.name):(p.brand||'ElectroMart');}
function addCart(p,btn){try{var k='electromart_cart_v1';var c=JSON.parse(localStorage.getItem(k)||'[]');c.push({id:p.id||p.sku,name:p.title||p.name,price:price(p),qty:1});localStorage.setItem(k,JSON.stringify(c));}catch(e){}if(btn){var t=btn.textContent;btn.textContent='Added ✓';setTimeout(function(){btn.textContent=t;},1200);}}

function render(root,dept,items){
var list=items.filter(function(p){return deptMatch(p,dept);});
var brands={};list.forEach(function(p){var b=normBrand(p);(brands[b]=brands[b]||[]).push(p);});
root.innerHTML='<div class="dept-hero"><div class="dept-breadcrumb">Home &rsaquo; '+dept+'</div><h1>'+({computers:'Computers &amp; Parts',laptops:'Laptops &amp; Accessories',printers:'Printers &amp; Parts'}[dept]||dept)+'</h1><div class="dept-count" id="emTotal"></div></div>'
+'<section class="dept-brand-strip" id="emBrandGrid"></section><section class="dept-parts-grid" id="emPartsGrid"></section>'
+'<section class="dept-toolbar" id="emToolbar"><input id="emSearch" class="dept-search" type="search" placeholder="Search in '+dept+'…" aria-label="Search in department">'
+'<div class="dept-price-pills" id="emPrice"></div>'
+'<label class="dept-sort">Sort <select id="emSort"><option value="featured">Featured</option><option value="price_asc">Price: Low to High</option><option value="price_desc">Price: High to Low</option><option value="rating">Top Rated</option></select></label>'
+'<div class="dept-active-chips" id="emChips"></div><div class="dept-result-count" id="emCount"></div></section>'
+'<section class="dept-products-grid" id="emProductsGrid"></section>';
root.querySelector('#emTotal').textContent=list.length+' items';
var bg=root.querySelector('#emBrandGrid'),pg=root.querySelector('#emPartsGrid'),g=root.querySelector('#emProductsGrid');
var state={dept:dept,brand:'',part:'',price:'all',q:'',sort:'featured',list:list};
Object.keys(brands).sort().forEach(function(b){var c=document.createElement('div');c.className='dept-brand-tile';c.innerHTML='<span class="dept-brand-badge">'+b+'</span><span class="dept-count-pill">'+brands[b].length+'</span>';c.onclick=function(){state.brand=(state.brand===b?'':b);apply();};bg.appendChild(c);});
(PARTS[dept]||[]).forEach(function(t){var c=document.createElement('div');c.className='dept-part-card';c.innerHTML='<strong>'+t+'</strong>';c.onclick=function(){state.part=(state.part===t?'':t);apply();};pg.appendChild(c);});
Object.keys(PRICE).forEach(function(k){var b=document.createElement('button');b.className='dept-price-pill'+(k==='all'?' active':'');b.dataset.price=k;b.textContent=PRICE_LABELS[k];b.onclick=function(){state.price=k;[].forEach.call(root.querySelectorAll('.dept-price-pill'),function(x){x.classList.toggle('active',x.dataset.price===k);});apply();};root.querySelector('#emPrice').appendChild(b);});
root.querySelector('#emSearch').oninput=function(e){state.q=e.target.value;apply();};
root.querySelector('#emSort').onchange=function(e){state.sort=e.target.value;apply();};
function apply(){var out=state.list.slice();if(state.brand)out=out.filter(function(p){return normBrand(p)===state.brand;});if(state.q){var q=state.q.toLowerCase();out=out.filter(function(p){return ((p.title||p.name||'')+' '+normBrand(p)+' '+(p.sku||p.id||'')).toLowerCase().indexOf(q)!==-1;});}var pr=PRICE[state.price]||PRICE.all;out=out.filter(function(p){var v=price(p);return v>=pr[0]&&v<pr[1];});if(state.sort==='price_asc')out.sort(function(a,b){return price(a)-price(b);});else if(state.sort==='price_desc')out.sort(function(a,b){return price(b)-price(a);});else if(state.sort==='rating')out.sort(function(a,b){return rating(b)-rating(a);});
// active chips + clear all + live count
var chips=root.querySelector('#emChips');chips.innerHTML='';
function chip(label,clear){var c=document.createElement('button');c.className='dept-chip';c.textContent=label+' ×';c.onclick=function(){clear();apply();};chips.appendChild(c);}
if(state.brand)chip(state.brand,function(){state.brand='';});if(state.part)chip(state.part,function(){state.part='';});if(state.q)chip('"'+state.q+'"',function(){state.q='';root.querySelector('#emSearch').value='';});if(state.price!=='all')chip(PRICE_LABELS[state.price],function(){state.price='all';[].forEach.call(root.querySelectorAll('.dept-price-pill'),function(x){x.classList.toggle('active',x.dataset.price==='all');});});
if(chips.children.length){var cl=document.createElement('button');cl.className='dept-clear-all';cl.textContent='Clear All Filters';cl.onclick=function(){state.brand='';state.part='';state.q='';state.price='all';state.sort='featured';root.querySelector('#emSearch').value='';root.querySelector('#emSort').value='featured';[].forEach.call(root.querySelectorAll('.dept-price-pill'),function(x){x.classList.toggle('active',x.dataset.price==='all');});apply();};chips.appendChild(cl);}
root.querySelector('#emCount').textContent='Showing '+out.length+' of '+state.list.length+' products';
draw(g,out);}
apply();}
function draw(g,items){g.innerHTML='';items.forEach(function(p){var c=document.createElement('div');c.className='dept-product-card';c.innerHTML='<div class="dept-img-box"><img alt="" src="'+img(p)+'"></div><span class="dept-brand-badge">'+normBrand(p)+'</span><div class="dept-title">'+(p.title||p.name||'')+'</div><div class="dept-stars">★★★★☆ <span class="dept-rating">'+(rating(p)?rating(p).toFixed(1):'4.0')+'</span></div><span class="dept-stock ok">In Stock</span><div class="dept-price">'+rupee(price(p))+'</div><span class="dept-deal-badge">Limited time deal</span><span class="dept-mrp">'+rupee(Math.round(price(p)*1.18))+'</span> <span class="dept-off">(15% off)</span><div class="dept-free">FREE Delivery by ElectroMart</div><button class="btn-dept-cart">Add to Cart</button>';c.querySelector('.btn-dept-cart').onclick=function(){addCart(p,c.querySelector('.btn-dept-cart'));};g.appendChild(c);});}
function init(dept){dept=(dept||'computers').toLowerCase();var root=document.querySelector('.dept-hub')||document.querySelector('main')||document.body;
fetch(apiBase()+'/products').then(function(r){return r.json();}).then(function(d){var items=Array.isArray(d)?d:(d.products||d.items||[]);render(root,dept,items.length?items:(window.EM_CATALOG||[]));}).catch(function(){render(root,dept,window.EM_CATALOG||[]);});}
window.EMInitDepartmentHub=init;})();
