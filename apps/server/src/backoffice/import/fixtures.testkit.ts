import { newProductDefaults } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import type { ImportContext } from "../product-csv";

/**
 * Other systems' export files for the import's tests: each header is the one the vendor
 * documents or ships in its own template; every row is made up.
 */

const csv = (...lines: string[]) => `${lines.join("\r\n")}\r\n`;

export const context = (overrides: Partial<ImportContext> = {}): ImportContext => ({
  pack: malaysia,
  defaults: newProductDefaults(malaysia, "retail"),
  products: [],
  archivedCount: 0,
  barcodeRows: 0,
  categories: [],
  ...overrides,
});

/** StoreHub's documented template fields (care.storehub.com/en/articles/5726807). */
export const STOREHUB = csv(
  "SKU,Parent Product SKU,Product Name,Category,Price Type,Unit,Tax-Inclusive Price,Min Price,Max Price,Cost,Product Tags,Barcode,Variant Name 1,Variant Value 1,Quantity,Warning Stock Level,Ideal Stock Level,Supplier,Tax Name,Kitchen Printer,Classification Code",
  "KOPI-O,,Kopi O,Drinks,Fixed,,2.20,,,0.80,,,,,,,,,SR6,,",
  "LATTE,,Latte,Drinks,Fixed,,,,,,,,Size,,,,,,SR,Bar,",
  "LATTE-R,LATTE,,,Fixed,,9.00,,,,,,Size,Regular,,,,,,,",
  "LATTE-L,LATTE,,,Fixed,,11.00,,,,,,Size,Large,,,,,,,",
  "CONSULT,,Consultation,Services,Variable,,,,,,,,,,,,,,,Do Not Print Kitchen Docket,",
);

/** Loyverse's export columns, as its exports have them (help.loyverse.com). */
export const LOYVERSE = csv(
  'Handle,SKU,Name,Category,Description,Sold by weight,Option 1 name,Option 1 value,Option 2 name,Option 2 value,Option 3 name,Option 3 value,Cost,Barcode,SKU of included item,Quantity of included item,Track stock,Available for sale [Kedai Contoh],Price [Kedai Contoh],In stock [Kedai Contoh],Low stock [Kedai Contoh],"Modifier - ""Extra shot""","Tax - ""SST"" (6%)"',
  "teh-tarik,10001,Teh Tarik,Drinks,,N,Size,Regular,,,,,0.50,,,,N,Y,2.50,,,Y,Y",
  "teh-tarik,10002,,,,,Size,Large,,,,,0.60,,,,N,Y,3.50,,,Y,Y",
  "nasi-lemak,10003,Nasi Lemak,Food,,N,,,,,,,,9556001234568,,,Y,Y,,12,,N,N",
);

/** Square's item library columns (squareup.com/help, articles 5153 and 8211). */
export const SQUARE = csv(
  "Reference Handle,Token,Item Name,Variation Name,Unit and Precision,SKU,Description,Reporting Category,Categories,GTIN,Item Type,Price,Archived,Sellable,Stockable,Default Unit Cost,Default Vendor Name,Current Quantity Kedai Contoh,New Quantity Kedai Contoh,Tax - SST (8%),Modifier Set - Add-ons",
  ",,Roti Canai,Regular,,RC-1,,Food,Food > Breakfast,,,1.80,N,,,,,,,N,Y",
  ",,Iced Latte,Small,,IL-S,,Drinks,Drinks,,,9.00,N,,,3.00,,10,,Y,",
  ",,Iced Latte,Large,,IL-L,,Drinks,Drinks,,,11.00,N,,,3.50,,8,,Y,",
  ",,Old item,Regular,,OLD,,,,,,5.00,Y,,,,,,,N,",
  ",,Market fish,Regular,,FISH,,,,,,Variable,N,,,,,,,N,",
);

/** Shopify's current product CSV (its product_template.csv), some columns left out. */
export const SHOPIFY = csv(
  "Title,URL handle,Description,Vendor,Product category,Type,Tags,Published on online store,Status,SKU,Barcodes,Option1 name,Option1 value,Option1 Linked To,Option2 name,Option2 value,Option2 Linked To,Price,Compare-at price,Cost per item,Charge tax,Tax code,Inventory tracker,Inventory quantity,Product image URL",
  "Batik Shirt,batik-shirt,Hand-drawn batik,Kedai Contoh,Apparel & Accessories > Clothing > Shirts,Shirt,,TRUE,Active,BS-S,ean:4006381333931,Size,S,,Colour,Blue,,59.00,,25.00,TRUE,20010,shopify,5,https://example.com/s.jpg",
  ",batik-shirt,,,,,,,,BS-M,,,M,,,Blue,,59.00,,25.00,TRUE,,shopify,3,",
  ",batik-shirt,,,,,,,,,,,,,,,,,,,,,,,https://example.com/s2.jpg",
  "Kopi beans 1kg,kopi-beans,,,Food > Coffee,,,TRUE,Active,KB-1,,Title,Default Title,,,,,45.00,,,FALSE,,shopify,20,",
  "Gift card,gift-card,,,,,,FALSE,Archived,GC,,Title,Default Title,,,,,50.00,,,FALSE,,,,",
);

/** Shopify's older product CSV columns. */
export const SHOPIFY_CLASSIC = csv(
  "Handle,Title,Body (HTML),Vendor,Type,Tags,Published,Option1 Name,Option1 Value,Variant SKU,Variant Grams,Variant Inventory Qty,Variant Price,Variant Taxable,Variant Barcode,Image Src,Cost per item,Status",
  "songkok,Songkok,,,Hats,,TRUE,Size,22,SK-22,100,4,45.00,TRUE,,,20.00,active",
  "songkok,,,,,,,,23,SK-23,100,2,45.00,TRUE,,,20.00,active",
);

/** Lightspeed Retail X-Series (Vend) products CSV columns, as a Vend export has them. */
export const LIGHTSPEED_X = csv(
  "handle,sku,composite_handle,composite_sku,composite_quantity,name,description,type,variant_option_one_name,variant_option_one_value,variant_option_two_name,variant_option_two_value,variant_option_three_name,variant_option_three_value,tags,supply_price,retail_price,tax_name,tax_value,account_code,account_code_purchase,brand_name,supplier_name,supplier_code,active,track_inventory,inventory_Main,reorder_point_Main,restock_level_Main",
  "sambal,SAMBAL-200,,,,Sambal 200g,,Groceries,,,,,,,,4.00,7.90,No Tax,,,,,,,1,1,24,,",
  "tshirt,TS-S,,,,T-shirt,,Apparel,Size,S,,,,,,10.00,29.00,,,,,,,,1,1,5,,",
  "tshirt,TS-M,,,,T-shirt,,Apparel,Size,M,,,,,,10.00,29.00,,,,,,,,1,1,7,,",
  "giftbox,GIFT,,,,Gift box,,Gifts,,,,,,,,,30.00,,,,,,,,1,0,,,",
  "giftbox,,sambal,SAMBAL-200,2,,,,,,,,,,,,,,,,,,,,,,,,",
  "oldmug,MUG,,,,Old mug,,Gifts,,,,,,,,,15.00,,,,,,,,0,0,,,",
);

/** Lightspeed Retail R-Series item export columns. */
export const LIGHTSPEED_R = csv(
  '"System ID","UPC","EAN","Custom SKU","Manufact. SKU","Item","Qty.","Price","Tax","Brand","Default Cost","Vendor","Category","Subcategory 1"',
  '"210000000001","036000291452","","CAP-01","M-1","Cap","3","$25.00","Yes","","10.00","","Apparel","Hats"',
);

/** Zettle's product library columns (zettle.com/gb/help/articles/2399581). */
export const ZETTLE = csv(
  "Name,Custom unit,VAT,Option 1 Name,Option 1 Value,Option 2 Name,Option 2 Value,Price,Cost price,Barcode,SKU,In stock,Category,Variant ID,Product ID",
  "Cendol,,6,Size,Small,,,4.50,,,CD-S,,Desserts,,",
  ",,,,Large,,,6.00,,,CD-L,,,,",
  "Custom cake,,8,,,,,,,,CAKE,,Cakes,,",
);

/** EasyStore's products template (support.easystore.co, add products in bulk). */
export const EASYSTORE = csv(
  "Handle,Title,Description,Body (HTML),Published,Taxable,Free Shipping,Track Inventory,Image1,Image2,Image3,Collection1,Collection2,Collection3,Tags,Brands,Vendor,Seller Note,Option1 Name,Option1 Value,Option2 Name,Option2 Value,Option3 Name,Option3 Value,SKU,Barcode,Weight,Weight Unit,Length,Width,Height,Price,Cost Price,Inventory,Inventory Policy,Compare At Price,Enabled",
  "kuih-raya,Kuih Raya Tin,,,Yes,No,No,Yes,,,,Kuih,,,,,,,Flavour,Almond London,,,,,KR-AL,,0.5,kg,,,,35.00,20.00,50,deny,,Yes",
  "kuih-raya,,,,,,,,,,,,,,,,,,Flavour,Tart Nenas,,,,,KR-TN,,0.5,kg,,,,32.00,18.00,40,deny,,Yes",
  "old-tin,Old Tin,,,No,No,No,No,,,,Kuih,,,,,,,,,,,,,OT,,,,,,,10.00,,,deny,,No",
);

/** iREAP POS's own template, ireappos-lite-masterdata.csv (`;`-separated). */
export const IREAP = csv(
  "Category;ItemCode;Description;UnitOfMeasure;NormalPrice;PromoPrice;WholesalePrice;WholesalePromoPrice;Cost;Tax;NonStock",
  "Minuman;;Teh O Ais;pcs;2,50;0;0;0;1,00;6;FALSE",
  "Snek;SN-01;Kerepek;pcs;3.00;0;0;0;0;0;FALSE",
);

/** WooCommerce's exporter columns (its sample_products.csv), some left out. */
export const WOOCOMMERCE = csv(
  'ID,Type,SKU,Name,Published,"Is featured?","Visibility in catalog","Short description",Description,"Tax status","Tax class","In stock?",Stock,"Sale price","Regular price",Categories,Tags,Images,Parent,"Attribute 1 name","Attribute 1 value(s)"',
  '10,variable,KAFTAN,Kaftan,1,0,visible,,,taxable,,1,,,,"Clothing > Kaftan",,,,Colour,"Red, Blue"',
  "11,variation,KAFTAN-RED,Kaftan - Red,1,0,visible,,,taxable,parent,1,4,,120,,,,id:10,Colour,Red",
  "12,variation,KAFTAN-BLUE,Kaftan - Blue,1,0,visible,,,taxable,parent,1,2,99,120,,,,KAFTAN,Colour,Blue",
  '13,simple,SONGKOK,Songkok,1,0,visible,,,taxable,,1,9,,45,"Clothing > Accessories, Sale",,,,,',
);

/** Odoo's product import template (product_template.xls), with Odoo's category label. */
export const ODOO = csv(
  "External ID,Name,Product Type,Internal Reference,Barcode,Sales Price,Cost,Weight,Sales Description,Product Category",
  "product_template_1,Beras 5kg,Storable Product,RICE-5,,21.90,18.00,5,,All / Groceries",
);
