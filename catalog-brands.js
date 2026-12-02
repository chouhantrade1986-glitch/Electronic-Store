/* ElectroMart — catalog brand normalization & department grouping (Phase 54 Part A). Pure, read-only; no DOM. */
(function () {
  var TITLE_BRANDS = [["Western Digital", "WD"], ["WD", "WD"], ["Canon", "Canon"], ["Epson", "Epson"], ["Brother", "Brother"], ["D-Link", "D-Link"], ["DLink", "D-Link"], ["Quick Heal", "Quick Heal"]];
  function normKey(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, ""); }
  function normalizeBrand(brand, title) {
    var b = String(brand || "").trim(); var n = normKey(b); var t = String(title || "").toLowerCase();
    if (!n || n === "generic" || n === "desktopcomputer" || n === "unknown" || n === "n/a" || n === "none") b = "";
    else if (n === "hp" || n === "hewlettpackard") return "HP";
    else if (n === "asus") return "ASUS";
    else if (n === "lenovo" || n === "lenovol") return "Lenovo";
    else if (n === "dell" || n === "deel") return "Dell";
    else if (n === "adata" || n === "adeta") return "ADATA";
    else if (n === "intel") return "Intel";
    else if (n === "wd" || n === "westerndigital") return "WD";
    else if (n === "dlink" || n === "d-link") return "D-Link";
    else if (n === "quickheal") return "Quick Heal";
    else if (n === "canon") return "Canon";
    else if (n === "epson") return "Epson";
    else if (n === "brother") return "Brother";
    else if (n === "apple") return "Apple";
    else if (n === "acer") return "Acer";
    else if (n === "seagate") return "Seagate";
    else if (n === "corsair") return "Corsair";
    else if (n === "coolermaster") return "Cooler Master";
    else if (n === "gigabyte") return "Gigabyte";
    else if (n === "antesports" || n === "antesports".replace("s","")) return "Ant Esports";
    else if (n === "zebronics") return "Zebronics";
    else if (n === "samsung") return "Samsung";
    else if (n === "toshiba") return "Toshiba";
    else if (n === "sony") return "Sony";
    else if (n === "gigabyte") return "Gigabyte";
    else if (b) { /* keep real brand, tidy case for single-word lowercase */ if (b === b.toLowerCase() && /^[a-z]+$/.test(b)) return b.charAt(0).toUpperCase() + b.slice(1); return b; }
    // brand missing/Generic -> detect from title
    for (var i = 0; i < TITLE_BRANDS.length; i++) { if (t.indexOf(TITLE_BRANDS[i][0].toLowerCase()) !== -1) return TITLE_BRANDS[i][1]; }
    return "ElectroMart";
  }
  function departmentFor(p) {
    var c = normKey(p && (p.category || p.department)); var t = String((p && (p.title || p.name)) || "").toLowerCase();
    if (/printer|cartridge|toner|printerhead|ink/.test(c) || /printer|cartridge|toner/.test(t)) return "Printers";
    if (/network|router|switch|wifi|d-?link|digisol|peripheral|keyboard|mouse/.test(c)) return "Networking & Peripherals";
    if (/laptop|notebook/.test(c) || /laptop/.test(t)) return "Laptops & Accessories";
    if (/ram|memory|ssd|hdd|storage|motherboard|processor|cpu|gpu|graphics|power|cabinet|cooling|smps|desktop|computer|component/.test(c)) return "Computers & Parts";
    return "Computers & Parts";
  }
  function subCategoryFor(p) {
    var c = normKey(p && (p.category || p.subCategory)); var t = String((p && (p.title || p.name)) || "").toLowerCase();
    if (/cartridge|toner|printerhead|ink/.test(t) || /cartridge|toner|ink/.test(c)) return "Printer Heads & Cartridges";
    if (/printer/.test(c) || /printer/.test(t)) return "Printers";
    if (/ram|memory|ddr/.test(c) || /\bram\b|memory/.test(t)) return "RAM & Storage";
    if (/ssd|hdd|storage|nvme|sata/.test(c) || /\bssd\b|\bhdd\b|nvme/.test(t)) return "RAM & Storage SSDs";
    if (/keyboard|mouse|headphone|audio|charger|accessor|cable|hub/.test(c)) return "Accessories & Peripherals";
    if (/laptop|notebook/.test(c)) return "Laptops";
    if (/desktop|cpu|processor|motherboard|cabinet|gpu|graphics|smps|power/.test(c)) return "Desktops & CPUs";
    return "Accessories & Peripherals";
  }
  function groupByBrandAndPart(products, opts) {
    opts = opts || {}; var groups = {}; var list = Array.isArray(products) ? products : [];
    list.forEach(function (p) {
      var dept = departmentFor(p); var brand = normalizeBrand(p.brand, p.title || p.name); var part = subCategoryFor(p);
      if (opts.dept && dept.toLowerCase() !== String(opts.dept).toLowerCase()) return;
      if (opts.brand && brand.toLowerCase() !== String(opts.brand).toLowerCase()) return;
      if (opts.part && part.toLowerCase() !== String(opts.part).toLowerCase()) return;
      groups[brand] = groups[brand] || { brand: brand, count: 0, parts: {}, items: [] };
      groups[brand].count++; groups[brand].items.push(p); groups[brand].parts[part] = groups[brand].parts[part] || []; groups[brand].parts[part].push(p);
    });
    return groups;
  }
  function shopByBrand(products, opts) { var g = groupByBrandAndPart(products, opts); return Object.keys(g).sort().map(function (k) { return { brand: k, count: g[k].count, parts: Object.keys(g[k].parts) }; }); }
  window.EMCatalogBrands = { normalizeBrand: normalizeBrand, departmentFor: departmentFor, subCategoryFor: subCategoryFor, groupByBrandAndPart: groupByBrandAndPart, shopByBrand: shopByBrand };
})();
