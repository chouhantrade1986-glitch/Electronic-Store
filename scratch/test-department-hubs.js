'use strict';const fs=require('fs'),path=require('path');const R=path.resolve(__dirname,'..');let p=0,f=0;function c(x,m){x?(p++,console.log('✓ '+m)):(f++,console.error('✗ '+m));}
const root='C:/Users/Lenovo E530/Documents/GitHub/Electronic-Store';const read=p=>fs.readFileSync(path.join(R,p),'utf8');
// load catalog-brands.js read-only in a sandbox window
const win={};new Function('window',read('catalog-brands.js'))(win);const B=win.EMCatalogBrands;c(!!B,'catalog-brands.js exposes EMCatalogBrands');
c(B.normalizeBrand('hp')==='HP'&&B.normalizeBrand('HP')==='HP','HP+hp→HP');c(B.normalizeBrand('Lenovol')==='Lenovo'&&B.normalizeBrand('Lenovo')==='Lenovo','Lenovo+Lenovol→Lenovo');c(B.normalizeBrand('Generic','WD SSD')==='WD','WD from title');c(B.normalizeBrand('Asus')==='ASUS','Asus→ASUS');c(B.normalizeBrand('Deel')==='Dell','Deel→Dell');c(B.normalizeBrand('Adeta')==='ADATA','Adeta→ADATA');c(B.normalizeBrand('intel')==='Intel','intel→Intel');
for(const pg of ['computers.html','laptops.html','printers.html']){const h=read(pg);c(h.includes('ElectroMart')&&h.includes('catalog-brands.js')&&h.includes('translations.js')&&h.includes('products-data.js')&&h.includes('universal-i18n-bus.js')&&h.includes('header.js')&&h.includes('menu-manager.js')&&h.includes('auth-state.js')&&h.includes('shared-search.js'),pg+' canonical 8-script + catalog-brands');c(/shopByBrand/i.test(h),pg+' shop-by-brand');}
const sm=read('sitemap.xml');for(const pg of ['computers.html','laptops.html','printers.html'])c(sm.includes(pg),'sitemap '+pg);
const hd=read('header.html')+read('header.js');c(hd.includes('computers.html')&&hd.includes('laptops.html')&&hd.includes('printers.html'),'drawer links');
c(read('products.js').includes('EMDepartmentFilter'),'products ?dept/&brand/&part');
c(!/amazon\.com/i.test(read('computers.html')+read('laptops.html')+read('printers.html')+read('catalog-brands.js')),'100% ElectroMart');
console.log(`\n=== ${p} passed, ${f} failed ===`);process.exit(f?1:0);
