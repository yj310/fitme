import type { ImportedProduct, SizeTable } from "./types";

/**
 * 'FITME에 담기' bookmarklet (feedback #20). Shops like 무신사·쿠팡 refuse our server, so this runs in the
 * user's own browser on the product page they are looking at: it reads JSON-LD / meta tags / option
 * <select>s / large photos and opens FITME's closet with the result in the URL *hash* (never sent to a
 * server, so it stays out of logs). Photos of other products are skipped: ones inside a link to another
 * product, and 에이블리's recommendation thumbnails ("GOODS_THUMB" in the image address), which sit above
 * the product's own detail photos and used to fill all 16 slots. The 실측 사이즈 table is read too
 * (scroll it into view first: shops draw it late); 무신사 keeps the size names beside the table. Its own cover and detail photos
 * ("GOODS_DETAIL", "GOODS_INFORMATION") go first, ahead of review photos and shop notices. Plain ES5 on purpose: no bundler helpers, no "%" (bookmarklets are
 * URL-decoded once before they run).
 */
const SOURCE = `(function(){
var O=__ORIGIN__;
function m(k){var e=document.querySelector('meta[property="'+k+'"],meta[name="'+k+'"]');return e?e.getAttribute("content")||"":""}
function abs(u){try{return new URL(u,location.href).href}catch(e){return ""}}
function cl(v,n){return String(v||"").replace(/\\s+/g," ").trim().slice(0,n)}
var t="",b="",imgs=[],vars=[],groups={},order=[];
function add(g,v){v=cl(v,41);if(!v||v.length>40)return;if(!groups[g]){groups[g]=[];order.push(g)}if(groups[g].indexOf(v)<0)groups[g].push(v)}
function im(v){if(!v)return[];if(typeof v=="string")return[v];if(v instanceof Array)return v.reduce(function(a,x){return a.concat(im(x))},[]);return im(v.url||v.contentUrl)}
function walk(d,f){if(d instanceof Array){d.forEach(function(x){walk(x,f)})}else if(d&&typeof d=="object"){f(d);if(d["@graph"])walk(d["@graph"],f)}}
[].forEach.call(document.querySelectorAll('script[type="application/ld+json"]'),function(s){try{walk(JSON.parse(s.textContent),function(n){var ty=[].concat(n["@type"]||[]).join(" ").toLowerCase();if(ty.indexOf("product")<0)return;t=t||n.name||"";var br=n.brand;b=b||(br&&(typeof br=="string"?br:br.name))||"";imgs=imgs.concat(im(n.image));(n.hasVariant||[]).forEach(function(v){var l=[v.color,v.size].filter(Boolean).join(" / ")||v.name||"";if(l)vars.push({label:cl(l,60),image:abs(im(v.image)[0]||"")});if(v.color)add("색상",v.color);if(v.size)add("사이즈",v.size)})})}catch(e){}});
t=t||m("og:title")||document.title;b=b||m("product:brand");
imgs=imgs.concat([m("og:image"),m("twitter:image")]);
[].forEach.call(document.querySelectorAll("select"),function(s){var h=[s.name,s.id,s.getAttribute("aria-label"),s.className].join(" ");if(!/opt|colou?r|size|색|컬러|사이즈|옵션/i.test(h))return;var g=gn(h);[].forEach.call(s.options,function(o){if(o.value&&!/선택|select|choose/i.test(o.text))add(g,o.text)})});
function gn(x){return /size|사이즈/i.test(x)?"사이즈":/colou?r|색|컬러/i.test(x)?"색상":"옵션"}
var nc=0;function nd(o){if(++nc>200000)return;if(o instanceof Array){o.forEach(nd)}else if(o&&typeof o=="object"){if(typeof o.name=="string"&&o.optionValues instanceof Array&&o.optionNo==null){var g=gn(o.name);o.optionValues.forEach(function(v){if(v&&typeof v.name=="string"&&!v.isDeleted)add(g,v.name)})}for(var k in o)nd(o[k])}}
var ndt=document.getElementById("__NEXT_DATA__");if(ndt){try{nd(JSON.parse(ndt.textContent))}catch(e){}}
var hs=document.documentElement.innerHTML.replace(/\\\\"/g,'"'),re=/"optionItemName":"([^"\\\\]{1,30})","optionItemValue":"([^"\\\\]{1,40})"/g,mm;while(mm=re.exec(hs)){var ns=mm[1].split(":"),vs=mm[2].split(":");if(ns.length>1&&ns.length==vs.length){for(var q=0;q<ns.length;q++)add(gn(ns[q]),vs[q])}else add(gn(mm[1]),mm[2])}
var ids=location.pathname.match(/\\d{5,}/g)||[];
function other(i){var a=i.closest&&i.closest("a[href]");if(!a)return false;var n=(a.getAttribute("href")||"").match(/\\d{5,}/g);return !!n&&!n.some(function(x){return ids.indexOf(x)>=0})}
[].forEach.call(document.images,function(i){var w=i.naturalWidth,h=i.naturalHeight,u=i.currentSrc||i.src;if(w>=300&&h>=300&&h/w<2.2&&w/h<1.6&&!/GOODS_THUMB/i.test(u)&&!other(i))imgs.push(u)});
var seen={},out=[];imgs.forEach(function(u){u=abs(u);if(/^https?:/.test(u)&&u.length<1500&&!seen[u]){seen[u]=1;out.push(u)}});
function own(u){return ids.some(function(x){return u.indexOf(x)>=0})||/GOODS_(DETAIL|INFORMATION)/.test(u)?0:1}out=out.map(function(u,i){return[own(u),i,u]}).sort(function(a,b){return a[0]-b[0]||a[1]-b[1]}).map(function(x){return x[2]});
var MR=/총장|기장|어깨|가슴|소매|허리|엉덩이|힙|허벅지|밑위|밑단|단면|암홀|둘레|길이|너비|발볼|굽/;
function nm(c){c=String(c||"").replace(",",".");if(/^\\s*[-—]\\s*$/.test(c))return null;var m=c.match(/-?\\d+(\\.\\d+)?/);if(!m)return null;var v=parseFloat(m[0]);return v>0&&v<=500?v:null}
function sz(){var tb=document.querySelectorAll("table");for(var i=0;i<tb.length;i++){var rows=[].map.call(tb[i].rows,function(r){return[].map.call(r.cells,function(c){return cl(c.innerText,40)})});for(var j=0;j<rows.length;j++){var names=rows[j].map(function(c){return c.replace(/^\\d+\\s*/,"")});if(names.filter(function(n){return MR.test(n)}).length<2)continue;var lab=names.length>0&&!MR.test(names[0]);var cols=(lab?names.slice(1):names).slice(0,12);var vr=rows.slice(j+1).filter(function(r){return r.length>=cols.length&&r.some(function(c){return nm(c)!==null})});var side=[];if(!lab){var a=tb[i].parentElement;for(var k=0;k<4&&a&&!side.length;k++){var kids=[].slice.call(a.children),ix=-1;for(var q=0;q<kids.length;q++)if(kids[q].contains(tb[i]))ix=q;for(var q2=ix-1;q2>=0&&!side.length;q2--){var tk=(kids[q2].innerText||"").split("\\n").map(function(x){return x.trim()}).filter(Boolean);if(tk.length>=vr.length&&tk.length<=vr.length+3)side=tk.slice(-vr.length)}a=a.parentElement}}var ro=[];vr.slice(0,15).forEach(function(r,n){var s=cl(lab?r[0]:(side[n]||""),20),cs=lab?r.slice(1):r;if(s)ro.push({size:s,values:cs.slice(0,cols.length).map(nm)})});if(cols.length&&ro.length)return{unit:"cm",columns:cols.map(function(c){return cl(c,20)}),rows:ro}}}return null}
if(!out.length){alert("이 페이지에서 상품 사진을 찾지 못했어요. 쇼핑몰의 상품 페이지에서 눌러 주세요.");return}
var d={v:__BV__,url:location.href,title:cl(t,200),brand:cl(b,40),images:out.slice(0,16),variants:vars.slice(0,40),option_groups:order.slice(0,4).map(function(k){return{name:k,values:groups[k].slice(0,40)}}),size_table:sz()};
window.open(O+"/closet#import="+encodeURIComponent(JSON.stringify(d)),"_blank")
})()`;

/** Bump when the bookmarklet learns something new: an older saved bookmark then shows "다시 끌어다 놓기". */
export const BOOKMARKLET_VERSION = 2;

export function bookmarkletHref(origin: string): string {
  const code = SOURCE.replace("__ORIGIN__", JSON.stringify(origin)).replace("__BV__", String(BOOKMARKLET_VERSION)).replace(/\n/g, "");
  return "javascript:" + encodeURIComponent(code);
}

const HASH_PREFIX = "#import=";

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function httpUrl(v: unknown): string {
  if (typeof v !== "string" || v.length > 2048) return "";
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
  } catch {
    return "";
  }
}

/**
 * Read a product handed over by the bookmarklet. Anyone can link to /closet#import=…, so every field is
 * re-checked here: only plain text and http(s) URLs survive, with the same caps as the API.
 */
export function readImportHash(hash: string): ImportedProduct | null {
  if (!hash.startsWith(HASH_PREFIX)) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(decodeURIComponent(hash.slice(HASH_PREFIX.length)));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const url = httpUrl(raw.url);
  const images = (Array.isArray(raw.images) ? raw.images : []).map(httpUrl).filter(Boolean).slice(0, 16);
  const variants = (Array.isArray(raw.variants) ? raw.variants : [])
    .map((v: Record<string, unknown>) => ({ label: str(v?.label, 60), image: httpUrl(v?.image) }))
    .filter((v) => v.label)
    .slice(0, 40);
  const option_groups = (Array.isArray(raw.option_groups) ? raw.option_groups : [])
    .map((g: Record<string, unknown>) => ({
      name: str(g?.name, 10),
      values: (Array.isArray(g?.values) ? g.values : []).map((x: unknown) => str(x, 40)).filter(Boolean).slice(0, 40),
    }))
    .filter((g) => g.name && g.values.length)
    .slice(0, 4);
  if (!url || (!images.length && !variants.some((v) => v.image))) return null;
  const size_table = readSizeTable(raw.size_table);
  return {
    url,
    host: new URL(url).hostname,
    title: str(raw.title, 200),
    brand: str(raw.brand, 40),
    images: [...new Set(images)],
    variants,
    option_groups,
    size_table,
    // The bookmark the user saved may predate the current code (2 = reads the 실측 사이즈 table).
    outdated: !(typeof raw.v === "number" && raw.v >= BOOKMARKLET_VERSION),
  };
}

/** A size table from the hash, re-checked like the rest: text labels, numbers 0–500 or null. */
function readSizeTable(v: unknown): SizeTable | null {
  if (!v || typeof v !== "object") return null;
  const t = v as Record<string, unknown>;
  const columns = (Array.isArray(t.columns) ? t.columns : []).map((c) => str(c, 20)).filter(Boolean).slice(0, 12);
  if (!columns.length) return null;
  const rows = (Array.isArray(t.rows) ? t.rows : [])
    .map((r: Record<string, unknown>) => ({
      size: str(r?.size, 20),
      values: columns.map((_, i) => {
        const x = Array.isArray(r?.values) ? r.values[i] : null;
        return typeof x === "number" && x > 0 && x <= 500 ? x : null;
      }),
    }))
    .filter((r) => r.size && r.values.some((x) => x !== null))
    .slice(0, 15);
  return rows.length ? { unit: "cm", columns, rows } : null;
}

// A hand-off that arrives while signed out would be lost on the way through /welcome (and onboarding):
// keep it for this tab until the closet opens.
const PENDING_KEY = "fitme:pending-import";

export function stashImportHash(): void {
  if (window.location.hash.startsWith(HASH_PREFIX)) sessionStorage.setItem(PENDING_KEY, window.location.hash);
}

export function hasPendingImport(): boolean {
  return !!sessionStorage.getItem(PENDING_KEY);
}

export function takePendingImport(): ImportedProduct | null {
  const hash = sessionStorage.getItem(PENDING_KEY);
  sessionStorage.removeItem(PENDING_KEY);
  return hash ? readImportHash(hash) : null;
}
