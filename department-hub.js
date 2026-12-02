/* ElectroMart brand-first department hub. window.EMInitDepartmentHub(dept) -> fetch /products (fallback EM_CATALOG), render brand/part/product cards. */
(function(){
var PARTS={printers:["Printers","Toner Cartridges","Printer Heads","Ink & Cables"],laptops:["Laptops","Laptop RAM","SSDs","Chargers/Accessories"],computers:["Desktops","RAM","Internal SSDs","PSUs","Peripherals"]};
function apiBase(){var c=window.__ELECTROMART_CONFIG__||{};return c.apiBaseUrl||c.PUBLIC_API_BASE_URL||(location.hostname==='127.0.0.1'||location.hostname==='localhost'?'http://localhost:4000/api':'/api');}
function price(p){return p.price||p.mrp||0;}function rupee(n){return '₹'+Number(n||0).toLocaleString('en-IN');}
function img(p){return p.image||p.img||p.imageUrl||p.thumbnail||'product-placeholder.svg';}
function deptMatch(p,dept){var s=((p.title||p.name||'')+' '+(p.category||'')).toLowerCase();if(dept==='printers')return /printer|toner|cartridge|ink/.test(s);if(dept==='laptops')return /laptop|notebook/.test(s);return !/printer|laptop/.test(s);}
function normBrand(p){return (window.EMCatalogBrands?window.EMCatalogBrands.normalizeBrand(p.brand,p.title||p.name):(p.brand||'ElectroMart'));}
function addCart(p){try{var k='electromart_cart_v1';var c=JSON.parse(localStorage.getItem(k)||'[]');c.push({id:p.id||p.sku,name:p.title||p.name,price:price(p),qty:1});localStorage.setItem(k,JSON.stringify(c));}catch(e){}}
function render(root,dept,items){
var B=window.EMCatalogBrands;var list=items.filter(function(p){return deptMatch(p,dept);});
var brands={};list.forEach(function(p){var b=normBrand(p);(brands[b]=brands[b]||[]).push(p);});
var brandNames=Object.keys(brands).sort();
root.innerHTML='<div class="dept-hero"><div class="dept-breadcrumb">Home &rsaquo; '+dept+'</div><h1>'+dept+'</h1><div class="dept-count">'+list.length+' items</div></div>'
+'<section class="dept-brand-grid" id="emBrandGrid"></section><section class="dept-parts-grid" id="emPartsGrid"></section><section class="dept-products-grid" id="emProductsGrid"></section>';
var bg=root.querySelector('#emBrandGrid'),pg=root.querySelector('#emPartsGrid'),g=root.querySelector('#emProductsGrid');
brandNames.forEach(function(b){var c=document.createElement('div');c.className='dept-brand-card';c.innerHTML='<span class="dept-brand-badge">'+b+'</span><span class="dept-count-pill">'+brands[b].length+'</span>';c.onclick=function(){draw(g,brands[b]);};bg.appendChild(c);});
(PARTS[dept]||[]).forEach(function(t){var c=document.createElement('div');c.className='dept-part-card';c.innerHTML='<strong>'+t+'</strong>';c.onclick=function(){draw(g,list);};pg.appendChild(c);});
draw(g,list);
}
function draw(g,items){g.innerHTML='';items.forEach(function(p){var c=document.createElement('div');c.className='dept-product-card';c.innerHTML='<div class="dept-img-box"><img alt="" src="'+img(p)+'"></div><div>'+(p.title||p.name||'')+'</div><div class="dept-stars">★★★★☆</div><div class="dept-price">'+rupee(price(p))+'</div><button class="btn-dept-cart">Add to Cart</button>';c.querySelector('.btn-dept-cart').onclick=function(){addCart(p);};g.appendChild(c);});}
function init(dept){dept=(dept||'computers').toLowerCase();var root=document.querySelector('.dept-hub')||document.querySelector('main')||document.body;
fetch(apiBase()+'/products').then(function(r){return r.json();}).then(function(d){var items=Array.isArray(d)?d:(d.products||d.items||[]);render(root,dept,items.length?items:(window.EM_CATALOG||[]));}).catch(function(){render(root,dept,window.EM_CATALOG||[]);});}
window.EMInitDepartmentHub=init;
})();
