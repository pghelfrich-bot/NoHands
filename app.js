const APP_VERSION = '2027-01-04a';
/* ============================================================
   LectureFlow — image-first presentation builder.
   Outline in → typed slides out. Content slides annotate a
   central figure with short labels + connector lines instead
   of bullet walls. Images come only from openly licensed
   providers, with attribution carried through to export.
   ============================================================ */
'use strict';

/* ================= constants ================= */

const SLIDE_W = 1280, SLIDE_H = 720;
const SVGNS = 'http://www.w3.org/2000/svg';

const LS = {
  settings: 'lectureflow.settings',
  index:    'lectureflow.decks',
  current:  'lectureflow.current',
  folders:  'lectureflow.folders',
  templates: 'lectureflow.templates',
  deck:   id => 'lectureflow.deck.' + id,
  taste:  'lectureflow.taste',
};

/* IndexedDB for deck content — no 5MB cap, survives large image decks */
const IDB = (() => {
  let _db = null;
  function openDb(){
    if (_db) return Promise.resolve(_db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('LectureFlowDecks', 1);
      r.onupgradeneeded = e => e.target.result.createObjectStore('decks');
      r.onsuccess = e => { _db = e.target.result; res(_db); };
      r.onerror = () => rej(r.error);
    });
  }
  async function get(key){
    const db = await openDb();
    return new Promise((res, rej) => {
      const r = db.transaction('decks','readonly').objectStore('decks').get(key);
      r.onsuccess = () => res(r.result ?? null);
      r.onerror = () => rej(r.error);
    });
  }
  async function set(key, val){
    const db = await openDb();
    return new Promise((res, rej) => {
      const tx = db.transaction('decks','readwrite');
      tx.objectStore('decks').put(val, key);
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
  }
  async function del(key){
    const db = await openDb();
    return new Promise((res, rej) => {
      const tx = db.transaction('decks','readwrite');
      tx.objectStore('decks').delete(key);
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
  }
  async function keys(){
    const db = await openDb();
    return new Promise((res, rej) => {
      const r = db.transaction('decks','readonly').objectStore('decks').getAllKeys();
      r.onsuccess = () => res(r.result || []);
      r.onerror = () => rej(r.error);
    });
  }
  return { get, set, del, keys };
})();

const WARM_WHITE = '#faf8f3';   // the plain ground for "photo on the first slide only"
const PALETTES = {
  ocean:  { accent:'#38bdf8', accent2:'#5eead4', accentInk:'#0b7cae',
            darkSolid:'#0b1f2e', lightSolid:'#f7fafc',
            darkBg:'linear-gradient(140deg,#06131d 0%,#0b2230 55%,#0e2d40 100%)',
            lightBg:'linear-gradient(165deg,#fbfdfe 0%,#f1f6fa 100%)' },
  forest: { accent:'#4ade80', accent2:'#bef264', accentInk:'#15803d',
            darkSolid:'#0b2017', lightSolid:'#f7fbf8',
            darkBg:'linear-gradient(140deg,#06150e 0%,#0b2017 55%,#103225 100%)',
            lightBg:'linear-gradient(165deg,#fbfefc 0%,#f0f7f2 100%)' },
  ember:  { accent:'#fb923c', accent2:'#fbbf24', accentInk:'#c2570b',
            darkSolid:'#221310', lightSolid:'#fcf9f6',
            darkBg:'linear-gradient(140deg,#170c08 0%,#241410 55%,#33200f 100%)',
            lightBg:'linear-gradient(165deg,#fefcfa 0%,#faf4ec 100%)' },
  plum:   { accent:'#c084fc', accent2:'#f0abfc', accentInk:'#8a3ddb',
            darkSolid:'#1c1228', lightSolid:'#fbf9fd',
            darkBg:'linear-gradient(140deg,#120b1c 0%,#1d1229 55%,#2a1840 100%)',
            lightBg:'linear-gradient(165deg,#fdfcfe 0%,#f6f1fa 100%)' },
  slate:  { accent:'#94a3b8', accent2:'#cbd5e1', accentInk:'#46586c',
            darkSolid:'#151c25', lightSolid:'#f8fafb',
            darkBg:'linear-gradient(140deg,#0e141b 0%,#151c25 55%,#1d2733 100%)',
            lightBg:'linear-gradient(165deg,#fcfdfe 0%,#f2f5f7 100%)' },
  indigo: { accent:'#818cf8', accent2:'#67e8f9', accentInk:'#4f46e5',
            darkSolid:'#131a33', lightSolid:'#f8f9fd',
            darkBg:'linear-gradient(140deg,#0c1124 0%,#141b36 55%,#1c244b 100%)',
            lightBg:'linear-gradient(165deg,#fcfdff 0%,#f2f4fb 100%)' },
};

/* the figure zone on content slides (where the central image lives) */
const FIGZONE = { x:425, y:175, w:430, h:435 };

/* annotation slots around the figure zone (alternating left / right, then bottom, top) */
const ANN_SLOTS = [
  {x:64,  y:190}, {x:928, y:190},
  {x:64,  y:362}, {x:928, y:362},
  {x:64,  y:520}, {x:928, y:520},
  {x:496, y:622}, {x:706, y:80},
];
const ANN_W = 288;
// Free text boxes hug their content by default (so no word is ever clipped and
// you move rather than resize them); they only wrap once they hit this cap, and
// an explicit drag-resize switches them to a fixed pixel width.
const TEXT_AUTO_MAX = 620;

/* Slide visual styles — shared by editor, thumbnails, present mode, and exports */
const SLIDE_CSS = `
.slide{position:relative;overflow:hidden;width:1280px;height:720px;flex:none;
  font-family:ui-sans-serif,system-ui,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;
  -webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.slide *{box-sizing:border-box;margin:0}
.slide .serif{font-family:'Iowan Old Style','Palatino Linotype',Palatino,Georgia,'Times New Roman',serif}
.slide.dark{color:#edf3f9}
/* fill-in mode: [[blanks]] keep the same box in every view (so handwriting lands
   where the tablet shows the words); only the ink changes */
.slide .lf-hasfill{line-height:1.6 !important}
.slide .lf-fill{border-bottom:2px solid transparent}
.slide.fv-presenter .lf-fill{color:#8a5d00 !important;border-bottom-color:rgba(138,93,0,.45)}
.slide.fv-presenter.dark .lf-fill{border-bottom-color:rgba(242,193,78,.5)}
.slide.fv-presenter.dark .lf-fill,.slide.fv-presenter .lf-chip:not(.lf-chip-light) .lf-fill{color:#f2c14e !important}
.slide.fv-projector .lf-fill{color:transparent !important;-webkit-text-fill-color:transparent;text-shadow:none !important;border-bottom-color:rgba(23,37,47,.34)}
.slide.fv-projector .lf-fill *{color:transparent !important;-webkit-text-fill-color:transparent;text-shadow:none !important}
.slide.fv-projector.dark .lf-fill{border-bottom-color:rgba(255,255,255,.42)}
/* the projector look: no dark boxes to write over (marker doesn't show on them).
   Colours only, so nothing moves between versions */
.slide.fv-projlook.light .lf-ann.lf-chip{background:#ffffff !important;color:#17252f !important;
  box-shadow:inset 0 0 0 1.5px rgba(23,37,47,.2) !important}
.slide.fv-projlook.light .lf-chip .lf-fill{color:#8a5d00 !important}
.slide.fv-projector.fv-projlook.light .lf-chip .lf-fill{color:transparent !important}
.slide .lf-draw{background:#ffffff;border:2px solid rgba(23,37,47,.28);border-radius:12px;overflow:hidden}
.slide .lf-draw img{object-fit:contain !important;width:100%;height:100%}
.slide .lf-draw-text{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:22px;
  text-align:center;font-style:italic;font-size:22px;line-height:1.4;color:#3b4a57}
.slide .lf-draw-text b{display:block;text-align:center;font-style:normal;font-size:14px;letter-spacing:2px;text-transform:uppercase;color:#8a5d00;margin-bottom:8px}
.slide.fv-projector .lf-draw{background:transparent;border-color:rgba(23,37,47,.3)}
.slide.fv-projector.dark .lf-draw{border-color:rgba(255,255,255,.35)}
.slide.light{color:#17252f}
.slide .lf-motif{position:absolute;inset:0;width:100%;height:100%;z-index:1;pointer-events:none}
.slide .lf-img{position:absolute}
.slide .lf-img img{display:block;width:100%;height:100%;-webkit-user-drag:none;user-select:none;pointer-events:none}
.slide .lf-img.photo img{object-fit:cover;border-radius:10px;box-shadow:0 16px 36px rgba(6,14,24,.35)}
.slide .lf-img.bleed img{object-fit:cover;border-radius:0;box-shadow:none}
.slide .lf-img.edge img{border-radius:0;box-shadow:none}
.slide .lf-img.shape-pill{filter:drop-shadow(0 10px 20px rgba(6,14,24,.3))}
.slide.arr-idea .lf-board-bottom{border-top:none;padding-top:0;font-style:normal!important;font-weight:700;line-height:1.2;text-wrap:balance;font-family:'Iowan Old Style','Palatino Linotype',Palatino,Georgia,'Times New Roman',serif}
.slide .lf-img.cut img{object-fit:contain;filter:drop-shadow(0 16px 24px rgba(6,14,24,.38))}
.slide .lf-img.bordered img{border:7px solid #fff;box-sizing:border-box;background:#fff}
/* image roles: a "place / zoom-in" photo is an oval vignette with a white ring */
.slide .lf-img.oval img{object-fit:cover;border-radius:50%;border:5px solid #fff;box-sizing:border-box;
  box-shadow:0 14px 30px rgba(6,14,24,.42)}
/* plain labels (no box) sit on the slide like hand-placed text; the open bottom
   line is the slide's big closing sentence without a banner */
.slide .lf-ann.lf-plain{font-weight:500;line-height:1.2;letter-spacing:0}
.slide .lf-ann.lf-plain::before,.slide .lf-ann.lf-open-bottom::before{display:none}
.slide.dark .lf-ann.lf-plain{color:#f4f8fb}
.slide .lf-ann.lf-onphoto,.slide.light .lf-ann.lf-onphoto{color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.95),0 0 12px rgba(0,0,0,.7)}
.slide .lf-open-bottom,.slide .lf-ann.lf-open-bottom{font-weight:500;line-height:1.16;letter-spacing:0}
/* editor-only: where a scene subject's image will go */
.slide .lf-scenehint.oval{border-radius:50%}
.slide .lf-scenehint{position:absolute;z-index:6;border:2px dashed var(--lf-accent);border-radius:14px;
  display:flex;align-items:center;justify-content:center;text-align:center;padding:10px;white-space:pre-line;
  font-size:15px;line-height:1.35;opacity:.7}
.slide .lf-cinescrim{position:absolute;inset:0;z-index:3;pointer-events:none;
  background:linear-gradient(to top, rgba(6,12,20,.86) 0%, rgba(6,12,20,.55) 24%, rgba(6,12,20,.12) 46%, rgba(6,12,20,0) 64%)}
.slide.cine{color:#fff}
.slide.cine .lf-box,.slide.cine .serif,.slide.cine .lf-ann,.slide.cine.light .lf-ann,.slide.cine.dark .lf-ann{color:#fff}
.slide.cine .lf-box{text-shadow:0 2px 16px rgba(0,0,0,.6)}
.slide.cine .lf-ann{text-shadow:0 1px 10px rgba(0,0,0,.7)}
.slide .lf-conn{position:absolute;inset:0;width:100%;height:100%;z-index:20;pointer-events:none}
.slide .lf-arrows{position:absolute;inset:0;width:100%;height:100%;z-index:45;pointer-events:none}
.slide .lf-mark{position:absolute;inset:0;width:100%;height:100%;z-index:46;pointer-events:none;overflow:visible}
.slide .lf-arrow-g,.slide .lf-mark{transition:opacity .35s ease}
.slide .lf-arrow-hit{stroke:transparent;stroke-width:18;pointer-events:stroke;cursor:grab}
.slide .lf-arrow-end{fill:#38bdf8;stroke:#fff;stroke-width:1.5;pointer-events:auto;cursor:pointer}
.slide .lf-arrow-line.selected{filter:drop-shadow(0 0 3px #38bdf8)}
.slide .lf-mark-hit{fill:none;stroke:transparent;stroke-width:18;pointer-events:stroke;cursor:pointer}
.slide .lf-mark.selected{filter:drop-shadow(0 0 2px #38bdf8) drop-shadow(0 0 4px #38bdf8)}
.slide .lf-arrow-bend{fill:#fbbf24}
.slide .lf-story{filter:drop-shadow(0 4px 6px rgba(0,0,0,.35))}
/* highlight rings: an outlined oval drawing the eye to one feature */
.slide .lf-ring{position:absolute;z-index:44;border-radius:50%;box-sizing:border-box;pointer-events:none;
  filter:drop-shadow(0 2px 4px rgba(0,0,0,.45))}
.slide .lf-ring.selected{pointer-events:auto;cursor:move}
.slide .lf-ring .lf-h{pointer-events:auto}
.slide .lf-rings-hit{position:absolute;inset:0;width:100%;height:100%;z-index:47;pointer-events:none}
.slide .lf-ring-hit{fill:none;stroke:transparent;stroke-width:16;pointer-events:stroke;cursor:pointer}
.slide .lf-ann{position:absolute;z-index:30;width:${ANN_W}px;font-size:19px;line-height:1.32;font-weight:600;letter-spacing:.1px}
.slide .lf-ann::before{content:'';display:block;width:22px;height:3px;border-radius:2px;background:var(--lf-accent);margin-bottom:7px}
.slide.light .lf-ann{color:#1d3142}
/* filled "chip" labels (Annotated figure) — auto-fit to their text, two
   readable presets: dark fill/white text (default) or beige/dark text */
.slide .lf-ann.lf-chip{padding:12px 16px;border-radius:8px;border-left:4px solid var(--lf-accent);
  background:rgba(10,18,28,.72);color:#fff;box-shadow:0 10px 24px rgba(6,14,24,.18)}
.slide .lf-ann.lf-chip:not(.lf-takeaway-banner){width:fit-content;min-width:80px}
.slide .lf-ann.lf-chip::before{display:none}
/* board-notes layout (fill-in decks): full-width lines with room to write */
.slide .lf-ann.lf-notes-pt{line-height:1.6;font-weight:600;padding-left:0}
.slide .lf-ann.lf-notes-pt:not(.lf-take-row)::before{display:none}
.slide .lf-ann.lf-notes-pt::before{position:absolute;left:0;top:.72em;width:12px;height:12px;margin:0;border-radius:50%}
/* whole-point annotations: open writing space on the projector (no rule, bullet or box) */
.slide.fv-projector .lf-annot::before{visibility:hidden}
.slide .lf-annot .lf-fill{padding:0 !important;border-bottom-color:transparent !important}
.slide.fv-projector .lf-annot.lf-chip,.slide.fv-projector .lf-annot.lf-anncard{background:transparent !important;box-shadow:none !important;border-color:transparent !important}
.slide .lf-ann.lf-take-row{padding-left:46px}
.slide .lf-ann.lf-take-row::before{content:attr(data-num);width:30px;height:30px;top:.18em;font-size:16px;line-height:30px;text-align:center;color:#fff;font-weight:700;background:var(--lf-accent)}
.slide .lf-board-bottom{font-weight:600;line-height:1.6;padding-top:14px;border-top:3px solid var(--lf-accent)}
.slide .lf-ann.lf-chip.lf-chip-light{background:#f6efe2;color:#23303d;box-shadow:0 10px 24px rgba(15,30,45,.10)}
/* the slide's one big takeaway — a CALLOUT or the last point — as a wide bottom banner */
.slide .lf-ann.lf-takeaway-banner{font-size:22px;font-weight:700;line-height:1.42;
  padding:18px 26px;border-radius:8px;border-left:8px solid var(--lf-accent)}
.slide .lf-ann-full{font-size:0.8em;font-weight:500;line-height:1.42;opacity:.85;margin-top:6px;letter-spacing:0;
  display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.slide .lf-anncard{border-radius:12px;padding:12px 16px}
.slide .lf-anncard::before{display:none}
.slide .lf-anncard .lf-ann-full{-webkit-line-clamp:3}
.slide .lf-ann-num{display:flex;align-items:center;justify-content:center;width:24px;height:24px;
  border-radius:50%;background:var(--lf-accent);color:#06222f;font-size:12.5px;font-weight:800;
  margin-bottom:8px;font-family:ui-sans-serif,system-ui,sans-serif}
.slide.light .lf-anncard{background:#ffffff;border:1.5px solid var(--lf-accent);box-shadow:0 8px 22px rgba(15,30,45,.08);color:#1d3142}
.slide.dark .lf-anncard{background:rgba(255,255,255,.06);border:1.5px solid var(--lf-accent)}
.slide .lf-take-chip{position:absolute;z-index:6;height:34px;border-radius:17px;display:flex;align-items:center;
  justify-content:center;font-size:13px;font-weight:800;letter-spacing:3px;text-transform:uppercase;color:#06222f}
/* caption overlaid on its own figure in a multi-figure "scene" layout */
.slide .lf-ann.lf-figcap{background:rgba(8,16,26,.6);border-radius:8px;padding:9px 12px;
  text-align:center;line-height:1.3;backdrop-filter:blur(1px)}
.slide.light .lf-ann.lf-figcap,.slide.dark .lf-ann.lf-figcap{color:#fff}
.slide .lf-anncard.lf-take{border-width:2.5px;box-shadow:0 14px 30px rgba(15,30,45,.18)}
.slide .lf-anncard.lf-take .lf-ann-num{width:28px;height:28px;font-size:14px}
.slide .lf-anncard.lf-take .lf-ann-text{font-size:1.05em}
.slide .lf-footer{position:absolute;z-index:40;font-size:13px;opacity:.55;bottom:18px;left:26px;letter-spacing:.5px}
.slide.poster,.slide.poster.light,.slide.poster .serif{font-family:'LF Poster',ui-sans-serif,system-ui,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1a1c1b}
.slide.poster [data-box="headline"]{font-weight:800!important;letter-spacing:-.03em;line-height:.98!important;text-wrap:balance}
.slide.poster .lf-block-h{letter-spacing:-.01em;line-height:1.1!important}
.slide.poster .lf-block-step .lf-block-h{line-height:1.2!important}
.slide.poster .lf-block-b{line-height:1.28!important}
.slide.poster .lf-block-h + .lf-block-b{margin-top:5px!important}
.slide.poster .lf-block-step > .lf-block-h + .lf-block-b{margin-top:0!important}
.slide.poster .lf-block-num{font-weight:800!important}
.slide.poster .lf-block.serif{font-style:normal!important;line-height:1.28!important}
.slide.poster .lf-block.serif .lf-block-h{font-weight:700}
.slide.poster[data-look="fine"] .lf-block-h{font-weight:500!important;line-height:1.26!important;letter-spacing:0}
.slide.poster[data-type="title"] .lf-block-h{font-weight:500!important;line-height:1.24!important;letter-spacing:0}
.slide.poster [data-box="kicker"]{letter-spacing:0!important;text-transform:none!important;opacity:1!important;font-weight:500!important}
.slide.poster [data-box="presenter"]{opacity:1!important;font-weight:700}
.slide.poster[data-type="title"] [data-box="callout"]{font-weight:600!important;line-height:1.16!important}
.slide.poster [data-box="outcomes"] div{height:auto!important;white-space:normal!important;opacity:1!important}
.slide.poster .lf-img.photo img{border-radius:0;box-shadow:none}
.slide.poster .lf-img.cut img{filter:none}
.slide.poster .lf-img.whole{mix-blend-mode:multiply}
.slide.poster .lf-img.whole img{object-fit:contain}
.slide.poster .lf-board-bottom{border-top:none;padding-top:0;line-height:1.2}
.slide.poster[data-look="plain"] .lf-ann,.slide.poster[data-look="plain"] .lf-board-bottom{letter-spacing:-.015em}
.slide.poster .lf-flow{display:none}
.slide.poster .lf-footer{opacity:.75}
.slide.poster.fv-presenter .lf-fill{color:#8c1220!important;border-bottom-color:rgba(140,18,32,.45)}
.slide .lf-credit{position:absolute;z-index:40;bottom:15px;left:84px;right:170px;font-size:11px;opacity:.55;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.slide .lf-flow{position:absolute;z-index:40;right:26px;bottom:20px;opacity:.85}
.slide .lf-panel{position:absolute;z-index:5;border-radius:14px;padding:18px 20px;overflow:hidden}
.slide.light .lf-panel{background:#ffffff;border:1px solid #e2e9ef;box-shadow:0 6px 18px rgba(15,30,45,.06)}
.slide.dark .lf-panel{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12)}
/* rows-and-columns table (Table layout): bold term cell + detail cell per row */
.slide .lf-table{position:absolute;z-index:5;display:flex;flex-direction:column;border-radius:10px;overflow:hidden}
.slide .lf-trow{display:flex;align-items:stretch}
.slide .lf-th,.slide .lf-td{padding:9px 16px;line-height:1.3;display:flex;align-items:center;min-width:0}
.slide .lf-th{font-weight:700;letter-spacing:.1px;color:var(--lf-accent)}
.slide .lf-td{font-weight:500}
.slide.light .lf-table{border:1px solid #dbe4ec;box-shadow:0 8px 22px rgba(15,30,45,.08)}
.slide.light .lf-trow{background:#ffffff}
.slide.light .lf-trow.alt{background:#f2f6fa}
.slide.light .lf-trow + .lf-trow{border-top:1px solid #e4ebf1}
.slide.light .lf-th{border-right:1px solid #e4ebf1}
.slide.light .lf-td{color:#24313d}
.slide.dark .lf-table{border:1px solid rgba(255,255,255,.14)}
.slide.dark .lf-trow{background:rgba(255,255,255,.05)}
.slide.dark .lf-trow.alt{background:rgba(255,255,255,.09)}
.slide.dark .lf-trow + .lf-trow{border-top:1px solid rgba(255,255,255,.1)}
.slide.dark .lf-th{border-right:1px solid rgba(255,255,255,.14)}
.slide.dark .lf-td{color:#e4ecf3}
/* over a photo, make the rows opaque enough to read on a busy background */
.slide.has-bg.bg-light .lf-trow{background:rgba(255,255,255,.94)}
.slide.has-bg.bg-light .lf-trow.alt{background:rgba(238,244,249,.94)}
.slide.has-bg.bg-light .lf-td{color:#1c2731}
.slide.has-bg.bg-dark .lf-trow{background:rgba(12,18,26,.86)}
.slide.has-bg.bg-dark .lf-trow.alt{background:rgba(20,28,38,.86)}
.slide.has-bg.bg-dark .lf-td{color:#eef4f9}
.slide.has-bg.bg-dark .lf-th{color:#dbe9f5}
/* editor-only add/delete controls for the table layout */
.slide .lf-tctl{position:absolute;z-index:41;border:none;cursor:pointer;font-family:ui-sans-serif,system-ui,sans-serif;
  display:flex;align-items:center;justify-content:center;background:rgba(10,18,28,.82);color:#fff;
  opacity:.5;transition:opacity .12s,background .12s,color .12s}
.slide .lf-tctl:hover{opacity:1}
.slide .lf-tctl-x{width:22px;height:22px;font-size:17px;line-height:1;border-radius:50%}
.slide .lf-tctl-x:hover{background:#c0392b}
.slide .lf-tctl-add{height:24px;padding:0 11px;font-size:13px;font-weight:600;border-radius:12px}
.slide .lf-tctl-add:hover{background:var(--lf-accent);color:#06222f}
.slide .lf-callout{position:absolute;z-index:35;border-left:4px solid var(--lf-accent);padding:10px 16px;
  font-size:18px;line-height:1.45;font-style:italic;border-radius:0 10px 10px 0}
.slide.light .lf-callout{background:rgba(255,255,255,.88);color:#22323e;box-shadow:0 6px 16px rgba(15,30,45,.07)}
.slide.dark .lf-callout{background:rgba(255,255,255,.06)}
.slide .lf-fighint{position:absolute;z-index:6;border:2px dashed var(--lf-accent);border-radius:12px;
  padding:10px 14px;font-size:13.5px;line-height:1.4;opacity:.75}
.slide .lf-bg{position:absolute;left:-5%;top:-5%;width:110%;height:110%;object-fit:cover;z-index:0}
.slide .lf-bgscrim{position:absolute;inset:0;z-index:0}
@keyframes lf-kenburns{from{transform:scale(1.02)}to{transform:scale(1.13) translate(-1.4%,-1%)}}
.slide.lf-motion .lf-img.bleed img,.slide.lf-motion .lf-bg{animation:lf-kenburns 26s ease-out both;will-change:transform}
.slide.lf-motion .lf-ann,.slide.lf-motion .lf-panel{transition:opacity .55s ease,transform .55s ease}
.slide .lf-unrevealed{opacity:0;transform:translateY(12px);pointer-events:none}
.slide .lf-anchor{position:absolute;z-index:48;width:15px;height:15px;margin:-7.5px 0 0 -7.5px;border-radius:50%;
  border:2.5px solid #fff;background:var(--lf-accent);box-shadow:0 0 0 2px rgba(0,0,0,.4),0 2px 6px rgba(0,0,0,.45);
  cursor:grab;touch-action:none;opacity:.6}
.slide .lf-anchor.pinned{opacity:1}
.slide .lf-anchor:hover{opacity:1;transform:scale(1.15)}
.slide .lf-anchor:active{cursor:grabbing}
.slide .lf-frame{position:absolute;inset:16px;border:2px solid rgba(20,32,44,.16);border-radius:8px;z-index:46;pointer-events:none}
.slide.dark .lf-frame{border-color:rgba(255,255,255,.4)}
.slide.has-bg .lf-frame{border-color:rgba(255,255,255,.6)}
/* keep the footer/credit/flow-arrow clear of the frame's border */
.slide.framed .lf-footer{bottom:32px}
.slide.framed .lf-credit{bottom:29px}
.slide.framed .lf-flow{bottom:34px}
/* with an HD background showing through (no wash), pick text colour to match the
   photo's brightness and add a legibility halo so it reads on any photo. Labels
   that carry their own background box (chips, cards, figure captions) are
   excluded — they manage their own contrast and must keep their own text colour. */
.slide.has-bg.bg-light:not(.cine):not(.bg-toned),
.slide.has-bg.bg-light:not(.cine):not(.bg-toned) .lf-box:not(.lf-chip):not(.lf-anncard):not(.lf-figcap),.slide.has-bg.bg-light:not(.cine):not(.bg-toned) .serif,.slide.has-bg.bg-light:not(.cine):not(.bg-toned) .lf-ann:not(.lf-chip):not(.lf-anncard):not(.lf-figcap){
  color:#16222c;text-shadow:0 1px 2px rgba(255,255,255,.92),0 0 18px rgba(255,255,255,.7)}
.slide.has-bg.bg-dark:not(.cine):not(.bg-toned),
.slide.has-bg.bg-dark:not(.cine):not(.bg-toned) .lf-box:not(.lf-chip):not(.lf-anncard):not(.lf-figcap),.slide.has-bg.bg-dark:not(.cine):not(.bg-toned) .serif,.slide.has-bg.bg-dark:not(.cine):not(.bg-toned) .lf-ann:not(.lf-chip):not(.lf-anncard):not(.lf-figcap){
  color:#f4f8fb;text-shadow:0 1px 4px rgba(0,0,0,.9),0 0 12px rgba(0,0,0,.65)}
.slide.bg-toned.bg-light .lf-frame{border-color:rgba(20,32,44,.22)}
.slide .lf-img.graphic img{filter:none}
/* shadow=none (lecture bundles): flat on the slide, and a photo gets square corners */
.slide .lf-img.flat img{box-shadow:none;filter:none}
.slide .lf-img.flat:not(.oval) img{border-radius:0}
.slide .lf-back{position:absolute;z-index:-1;pointer-events:none}
.slide .lf-back.soft{inset:4px;background:rgba(250,248,243,.86);box-shadow:0 0 22px 24px rgba(250,248,243,.86);border-radius:20px}
.slide .lf-back.paper{inset:-16px;background:#faf8f3;border-radius:3px}
/* over a photo, firm up the dark chip fill so white text always reads against a
   busy background (the translucent .72 default lets too much photo through) */
.slide.has-bg .lf-ann.lf-chip:not(.lf-chip-light){background:rgba(9,15,23,.92)}
/* inline / display math (KaTeX), typeset from $...$ and $$...$$ in slide text */
.lf-math{color:inherit}
.lf-math-display{display:block;margin:.35em 0;text-align:center;overflow-x:auto}
.lf-math .katex,.lf-math-display .katex{color:inherit;font-size:1.08em}
#present-notes .lf-math-display{text-align:left}
`;

const SAMPLE_OUTLINE = `# How Rivers Shape the Land
Presenter: Dr. Maya Chen
Date: Spring term · Geomorphology 101
Design: ocean blues, calm, image-first

1. TYPE: title
   HEADLINE: How Rivers Shape the Land

2. TYPE: roadmap
   HEADLINE: Today's journey
   POINTS:
   - Where rivers begin
   - The power of moving water
   - Erosion and deposition
   - Deltas: where rivers end
   - Why it matters to people

3. TYPE: section
   HEADLINE: Where rivers begin
   FIGURE: mountain stream snowmelt source

4. TYPE: content
   HEADLINE: A river is born in the highlands
   POINTS:
   - Snowmelt and rainfall collect in steep V-shaped valleys
   - The gradient is steepest here, so the water moves fastest
   - Tributaries join and multiply the flow downstream
   - Headward erosion cuts backward into the mountain over millennia
   CALLOUT: Most of a river's energy is spent simply moving water — only a fraction reshapes the land.
   FIGURE: mountain headwater stream cutting through rock
   NOTES: Ask which local rivers students can trace to a source.

5. TYPE: content
   HEADLINE: Moving water is a conveyor belt
   POINTS:
   - Faster water carries larger particles, from silt up to boulders
   - Halve the speed and the largest load a river can move collapses
   - Sediment travels by bouncing, rolling, and floating in suspension
   - Most transport happens in a handful of flood days per year
   FIGURE: muddy sediment-laden river in flood, aerial

6. TYPE: content
   HEADLINE: Erode outside, deposit inside
   POINTS:
   - On a bend, the outside bank is cut away by faster flow
   - The inside of the bend collects a slip-off slope of sand
   - Meanders therefore migrate across the valley over time
   - An abandoned loop becomes an oxbow lake
   CALLOUT: A meander is a self-portrait of the river's past positions.
   FIGURE: aerial photo of winding river meanders and oxbow lake

7. TYPE: section
   HEADLINE: Where rivers end
   FIGURE: river delta from satellite

8. TYPE: content
   HEADLINE: Deltas: the river unloads
   POINTS:
   - Flow decelerates when the river meets standing water
   - Sediment drops in order of size and builds new land seaward
   - Distributary channels split and braid across the deposit
   - Deltas host some of the densest farmland on Earth
   FIGURE: satellite image of a river delta with distributaries

9. TYPE: takeaway
   HEADLINE: Rivers are the slowest sculptors — and the most patient.
   CALLOUT: Every floodplain, terrace, and delta is a memory of moving water.
   POINTS:
   - source
   - transport
   - erosion
   - deposition
`;

/* ================= tiny helpers ================= */

const $  = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));

function el(tag, cls, style, text){
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (style) n.style.cssText = style;
  if (text != null) n.textContent = text;
  return n;
}
function svgEl(inner, cls){
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('viewBox', `0 0 ${SLIDE_W} ${SLIDE_H}`);
  if (cls) s.setAttribute('class', cls);
  s.innerHTML = inner;
  return s;
}
function uid(){ return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3); }
function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }
function debounce(fn, ms){
  let t;
  const wrapped = (...a) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
  // run fn immediately and cancel any pending call — used before navigating
  // away so the in-progress edit isn't lost to a timer that never fires
  wrapped.flush = (...a) => { if (t != null){ clearTimeout(t); t = null; fn(...a); } };
  return wrapped;
}
function escHTML(s){ return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function stripHTML(s){ const d = document.createElement('div'); d.innerHTML = s || ''; return d.textContent.trim(); }
function pad2(n){ return String(n).padStart(2, '0'); }

/* ================= inline math (KaTeX) ================= */

/* Split text into alternating plain-text and math segments, recognizing
   $$...$$ (display) and $...$ (inline). Uses Pandoc-style delimiter rules so
   ordinary prose like "funding ranges from $5 to $10 million" isn't mistaken
   for an equation: an opening $ must be followed by a non-space character
   and the closing $ must be preceded by a non-space character and not
   immediately followed by a digit. */
function splitMathSegments(text){
  const re = /\$\$([\s\S]+?)\$\$|\$(?!\s)((?:\\\$|[^$\n])+?)(?<!\\)(?<!\s)\$(?!\d)/g;
  const segs = [];
  let last = 0, m;
  while ((m = re.exec(text))){
    if (m.index > last) segs.push({ math: false, text: text.slice(last, m.index) });
    if (m[1] != null) segs.push({ math: true, display: true, tex: m[1].trim() });
    else segs.push({ math: true, display: false, tex: m[2].replace(/\\\$/g, '$') });
    last = re.lastIndex;
  }
  if (last < text.length) segs.push({ math: false, text: text.slice(last) });
  return segs;
}

/* KaTeX is loaded from a CDN on first use (mirrors the pptxgenjs export
   dependency) so decks without equations never pay for it. */
let katexReady = false, katexLoading = null;
function ensureKatex(){
  if (katexReady) return Promise.resolve();
  if (!katexLoading){
    const css = new Promise((res, rej) => {
      if (document.querySelector('link[data-katex]')) return res();
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.dataset.katex = '1';
      l.href = 'https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css';
      l.onload = res; l.onerror = () => rej(new Error('katex css load failed'));
      document.head.appendChild(l);
    });
    katexLoading = Promise.all([loadScript('https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.js'), css])
      .then(() => { katexReady = true; });
  }
  return katexLoading;
}

/* re-render whatever's currently on screen once KaTeX finishes loading, so
   equations that were shown as raw $...$ source pop into typeset notation */
function rerenderMath(){
  try {
    if (presenting) renderPresent(0);
    else if (state.deck) refreshAll();
  } catch (e) {}
}

/* Set `node`'s content to `text`, typesetting any $...$ / $$...$$ segments
   with KaTeX. Falls back to the raw source (delimiters included) until KaTeX
   has loaded, or if a segment doesn't parse as valid TeX. Plain text with no
   math is set via textContent exactly as before (cheap, common case). */
const FILL_RE = /\[\[([\s\S]*?)\]\]/g;
function hasFill(t){ return typeof t === 'string' && /\[\[[\s\S]*?\]\]/.test(t); }
/* fill-in text shown in full (brackets dropped) */
function stripFill(t){ return typeof t === 'string' ? t.replace(FILL_RE, '$1').replace(/\[\[|\]\]/g, '') : t; }
/* plain text for a view: the projector/handout get a sized blank instead of the words */
/* a whole point inside [[ ]]: an annotation written on the board (open space on
   the projector), not a blank inside a printed line */
function isAnnotation(t){
  return typeof t === 'string' && /^\s*\[\[(?:(?!\]\])[\s\S])*\]\]\s*$/.test(t);
}
function isAnnotationPoint(a){ return !!a && isAnnotation((a.full && a.full.trim()) ? a.full : a.text); }
function fillPlain(t, view){
  if (typeof t !== 'string') return t;
  if (view === 'projector' && isAnnotation(t)) return '';
  if (view !== 'projector') return stripFill(t);
  return t.replace(FILL_RE, (m, inner) => '_'.repeat(Math.max(4, Math.round(inner.length * 1.4))));
}
function setMathContent(node, text){
  text = text == null ? '' : String(text);
  if (hasFill(text)){
    node.dataset.mathRaw = text;
    node.textContent = '';
    node.classList.add('lf-hasfill');
    let last = 0;
    for (const m of text.matchAll(FILL_RE)){
      if (m.index > last) appendMathSegs(node, text.slice(last, m.index));
      // reserve ~1.4× the words' width: handwriting is bigger than type
      const pad = (m[1].length * 0.1).toFixed(2);
      const span = el('span', 'lf-fill', `padding:0 ${pad}em;`);
      appendMathSegs(span, m[1]);
      node.appendChild(span);
      last = m.index + m[0].length;
    }
    if (last < text.length) appendMathSegs(node, text.slice(last));
    return;
  }
  node.classList.remove('lf-hasfill');
  const segs = splitMathSegments(text);
  if (segs.length === 1 && !segs[0].math){ node.textContent = text; delete node.dataset.mathRaw; return; }
  node.dataset.mathRaw = text;
  node.textContent = '';
  appendMathSegs(node, text);
}
function appendMathSegs(node, text){
  const segs = splitMathSegments(text);
  for (const seg of segs){
    if (!seg.math){ if (seg.text) node.appendChild(document.createTextNode(seg.text)); continue; }
    const span = el(seg.display ? 'div' : 'span', 'lf-math' + (seg.display ? ' lf-math-display' : ''));
    const src = (seg.display ? '$$' : '$') + seg.tex + (seg.display ? '$$' : '$');
    if (katexReady){
      try { katex.render(seg.tex, span, { throwOnError: false, displayMode: seg.display }); }
      catch (e) { span.textContent = src; }
    } else {
      span.textContent = src;
      ensureKatex().then(rerenderMath).catch(() => {});
    }
    node.appendChild(span);
  }
}

/* like el(), but typesets $...$ / $$...$$ math in `text` instead of setting
   it as plain textContent — for slide-authored content (headlines, points,
   callouts, …) so equations render smoothly */
function elMath(tag, cls, style, text){
  const n = el(tag, cls, style, null);
  setMathContent(n, text);
  return n;
}

/* ---------- best-effort LaTeX -> plain text, for PPTX export ---------- */

const MATH_GREEK = { alpha:'α', beta:'β', gamma:'γ', delta:'δ', epsilon:'ε', varepsilon:'ε',
  zeta:'ζ', eta:'η', theta:'θ', vartheta:'ϑ', iota:'ι', kappa:'κ', lambda:'λ', mu:'μ', nu:'ν',
  xi:'ξ', pi:'π', varpi:'ϖ', rho:'ρ', varrho:'ϱ', sigma:'σ', varsigma:'ς', tau:'τ',
  upsilon:'υ', phi:'φ', varphi:'φ', chi:'χ', psi:'ψ', omega:'ω',
  Alpha:'Α', Beta:'Β', Gamma:'Γ', Delta:'Δ', Epsilon:'Ε', Zeta:'Ζ', Eta:'Η', Theta:'Θ',
  Iota:'Ι', Kappa:'Κ', Lambda:'Λ', Mu:'Μ', Nu:'Ν', Xi:'Ξ', Pi:'Π', Rho:'Ρ', Sigma:'Σ',
  Tau:'Τ', Upsilon:'Υ', Phi:'Φ', Chi:'Χ', Psi:'Ψ', Omega:'Ω' };
const MATH_SYM = { times:'×', cdot:'·', div:'÷', pm:'±', mp:'∓', leq:'≤', le:'≤', geq:'≥', ge:'≥',
  neq:'≠', ne:'≠', approx:'≈', sim:'∼', simeq:'≃', equiv:'≡', propto:'∝', infty:'∞',
  partial:'∂', nabla:'∇', rightarrow:'→', to:'→', longrightarrow:'→', leftarrow:'←',
  leftrightarrow:'↔', Rightarrow:'⇒', Leftarrow:'⇐', sum:'Σ', prod:'Π', int:'∫', oint:'∮',
  forall:'∀', exists:'∃', in:'∈', notin:'∉', subset:'⊂', subseteq:'⊆', cup:'∪', cap:'∩',
  emptyset:'∅', varnothing:'∅', cdots:'⋯', ldots:'…', dots:'…', circ:'°', degree:'°',
  perp:'⊥', parallel:'∥', therefore:'∴', because:'∵', angle:'∠', prime:'′' };
const MATH_SUP = { '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹',
  '+':'⁺','-':'⁻','=':'⁼','(':'⁽',')':'⁾','n':'ⁿ','i':'ⁱ' };
const MATH_SUB = { '0':'₀','1':'₁','2':'₂','3':'₃','4':'₄','5':'₅','6':'₆','7':'₇','8':'₈','9':'₉',
  '+':'₊','-':'₋','=':'₌','(':'₍',')':'₎','a':'ₐ','e':'ₑ','h':'ₕ','i':'ᵢ','j':'ⱼ','k':'ₖ',
  'l':'ₗ','m':'ₘ','n':'ₙ','o':'ₒ','p':'ₚ','r':'ᵣ','s':'ₛ','t':'ₜ','u':'ᵤ','v':'ᵥ','x':'ₓ' };

function texSupSub(content, map, prefix){
  const chars = [...content].map(c => map[c]);
  return chars.every(Boolean) ? chars.join('') : prefix + '(' + content + ')';
}

/* Best-effort LaTeX -> plain text for contexts that can't typeset math
   (PPTX export): handles \frac, \sqrt, Greek letters, common operators, and
   sub/superscripts via unicode where a matching character exists. */
function texToPlain(tex){
  let s = tex;
  s = s.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, a, b) => `(${texToPlain(a)})/(${texToPlain(b)})`);
  s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, a) => `√(${texToPlain(a)})`);
  s = s.replace(/\\(?:text|mathrm|mathbf|boldsymbol|mathit|operatorname)\s*\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\left|\\right/g, '');
  s = s.replace(/\\([a-zA-Z]+)/g, (m, name) => MATH_GREEK[name] || MATH_SYM[name] || name);
  s = s.replace(/\^\{([^{}]*)\}|\^(.)/g, (m, b, c) => texSupSub(b != null ? b : c, MATH_SUP, '^'));
  s = s.replace(/_\{([^{}]*)\}|_(.)/g, (m, b, c) => texSupSub(b != null ? b : c, MATH_SUB, '_'));
  s = s.replace(/[{}]/g, '');
  return s.replace(/\s+/g, ' ').trim();
}

/* PPTX text boxes can't typeset TeX — flatten $...$ / $$...$$ segments to a
   readable plain-text approximation, leaving ordinary text untouched. */
function mathToPlainText(text){
  if (typeof text !== 'string' || !text.includes('$')) return text;
  return splitMathSegments(text).map(seg => seg.math ? texToPlain(seg.tex) : seg.text).join('');
}

/* true if any slide-authored text in the deck contains $...$ / $$...$$ math */
function deckHasMath(deck){
  const fields = [];
  for (const s of deck.slides){
    fields.push(s.headline, s.callout, s.notes);
    for (const a of (s.annotations || [])) fields.push(a.text, a.full);
    for (const t of (s.texts || [])) fields.push(t.text);
  }
  for (const o of (deck.overlays || [])) fields.push(o.text);
  return fields.some(f => typeof f === 'string' && splitMathSegments(f).some(seg => seg.math));
}

/* words that add no search value — articles, age/sex modifiers, and the
   "photo of / aerial view / detailed" descriptive filler that makes a FIGURE
   prompt too specific for stock image search to match */
const FIGURE_FILLER = new Set([
  'a', 'an', 'the', 'male', 'female', 'juvenile', 'adult', 'baby', 'young', 'old',
  'photo', 'photograph', 'image', 'picture', 'pic', 'illustration', 'diagram', 'render',
  'rendering', 'drawing', 'showing', 'depicting', 'featuring', 'illustrating', 'view',
  'closeup', 'close', 'up', 'detailed', 'high', 'resolution', 'hd', 'aerial', 'shot',
  'scene', 'across', 'through', 'between', 'among', 'amongst', 'comparison', 'versus', 'vs',
  'graph', 'chart', 'plot', 'curve', 'data', 'map',
]);
/* grammatical glue that stock-photo search treats as noise ("graph of growth
   for elk" should search "graph growth elk", not waste words on "of"/"for") */
const QUERY_STOP = new Set(('of in on for with and to by from at into onto its their how why what when where which who whom is are was were be been being can may might will would should could that this these those than then as vs about over under per via within without not no do does did has have had it they we you our your them there here very more most less least much many some any each every other such only also just both either while during after before because so if').split(' '));
/* reduce a phrase to a few concrete search keywords: take the part before any
   comma, split compounds, drop filler words, and cap the length */
function keywordize(text, max = 4){
  return (text || '')
    .split(',')[0]
    .replace(/[-/]/g, ' ')
    .replace(/[^\w\s]/g, ' ')
    .toLowerCase()
    .split(/\s+/)
    .filter(w => w && !FIGURE_FILLER.has(w) && !QUERY_STOP.has(w) && !/^\d+$/.test(w))
    .slice(0, max)
    .join(' ');
}

/* ---------- search suggestions for a slide ----------
   Free image libraries match literal words in photo titles, so a slide's
   headline ("Compensatory mortality offsets harvest") finds nothing. Each slide
   gets a short list of concrete, photographable queries: from Haiku when a key
   is set (cached on the slide until its text changes), else a local heuristic
   that favours scientific names and concrete nouns. */
function localSearchTerms(s){
  const out = [];
  const add = t => { t = (t || '').trim().toLowerCase(); if (t.length > 2 && !out.includes(t)) out.push(t); };
  missingPictures(s).forEach(m => m.terms.forEach(add));
  const labels = (s.annotations || []).map(a => a.full || a.text);
  const all = [s.figure, s.headline, ...labels].filter(Boolean).join(' . ');
  for (const m of all.matchAll(/\(([A-Z][a-z]+ [a-z]{3,})\)/g)) add(m[1]);          // (Canis lupus)
  if (s.figure){
    const { primary, alternates } = splitFigureTerms(s.figure);
    add(keywordize(primary, 3));
    alternates.forEach(a => add(keywordize(a, 3)));
  }
  add(keywordize(s.headline, 3));
  for (const l of labels) add(keywordize(l, 3));
  return out.slice(0, 6);
}
const SEARCH_TERMS_SYS = `You write image-search queries for one slide in a university lecture deck. The queries go to free photo libraries (Wikimedia Commons, Openverse, Unsplash, Pexels) that match literal words in photo titles and tags, so abstract ideas find nothing.

Return 5 queries, best first:
- 1 to 3 words each, naming concrete things a photo or a well-known diagram shows: species (common name, and the scientific name as its own query when the slide is about a species), animals doing something, habitats, places, equipment, people doing fieldwork.
- Turn abstract ideas into something visible. For example: "compensatory mortality" becomes "mallard duck" or "duck hunter"; "public trust doctrine" becomes "national wildlife refuge"; "carrying capacity" becomes "deer herd winter".
- Use the exact species, place or object the slide names. Never use vague words like "nature", "wildlife", "concept", "management", "graph".

Reply with ONLY a JSON array of strings.`;
const searchTermsInflight = new Map();
function slideTermsKey(s){
  return quickHash([s.headline, s.figure, ...(s.annotations || []).map(a => a.text)].join('|'));
}
function cachedSearchTerms(s){
  const miss = missingPictures(s)[0];
  if (miss && miss.terms.length) return miss.terms;
  return (s.searchTerms && s.searchTerms.key === slideTermsKey(s) && s.searchTerms.terms.length) ? s.searchTerms.terms : null;
}
async function slideSearchTerms(s){
  const cached = cachedSearchTerms(s);
  if (cached) return cached;
  const local = localSearchTerms(s);
  if (!settings.anthropicKey) return local;
  const key = slideTermsKey(s), flight = s.id + key;
  if (searchTermsInflight.has(flight)) return searchTermsInflight.get(flight);
  const p = (async () => {
    try {
      const user = [
        state.deck && state.deck.title ? 'Deck: ' + state.deck.title : '',
        s.headline ? 'Headline: ' + s.headline : '',
        s.figure ? 'Intended figure: ' + s.figure : '',
        (s.annotations || []).length ? 'Labels: ' + s.annotations.map(a => a.text).filter(Boolean).join('; ') : '',
        s.callout ? 'Takeaway: ' + s.callout : '',
      ].filter(Boolean).join('\n');
      const raw = await anthropicMessage({ system: SEARCH_TERMS_SYS, user, maxTokens: 200, model: 'claude-haiku-4-5' });
      const arr = JSON.parse((raw.match(/\[[\s\S]*\]/) || [raw])[0])
        .map(x => String(x).trim().toLowerCase()).filter(x => x && x.length < 60);
      if (!arr.length) return local;
      const terms = [...new Set([...arr, ...local])].slice(0, 7);
      s.searchTerms = { key, terms };
      return terms;
    } catch (e){ return local; }
    finally { searchTermsInflight.delete(flight); }
  })();
  searchTermsInflight.set(flight, p);
  return p;
}
async function slideSeedAsync(s){
  const terms = await slideSearchTerms(s);
  return { primary: terms[0] || keywordize(s.figure || s.headline || ''), alternates: terms.slice(1, 3) };
}

/* break a FIGURE prompt like "peacock male, alternatively a bird of paradise
   or a kingfisher" into one simple primary search term plus optional
   alternates, so image search gets short keyword queries instead of one long one */
function splitFigureTerms(text){
  text = (text || '').trim();
  if (!text) return { primary: '', alternates: [] };
  const parts = text
    .split(/\s*,?\s*(?:or\s+)?alternatively\s*,?\s*|\s+or\s+|\s*\/\s*/i)
    .map(p => p.trim())
    .filter(Boolean);
  let [primary, ...rest] = parts;
  primary = keywordize(primary) || keywordize(text);
  const alternates = [...new Set(rest.map(keywordize).filter(Boolean))];
  return { primary, alternates };
}

/* 'rgb(r,g,b)' / 'rgba(r,g,b,a)' -> '#rrggbb' (falls back to black) */
function rgbToHex(rgb){
  const m = (rgb || '').match(/[\d.]+/g);
  if (!m || m.length < 3) return '#000000';
  return '#' + m.slice(0, 3).map(n => clamp(Math.round(+n), 0, 255).toString(16).padStart(2, '0')).join('');
}

/* '#rrggbb' + alpha (0-1) -> 'rgba(r,g,b,a)' */
function hexA(hex, alpha){
  const h = (hex || '#000000').replace('#', '');
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/* annotation connector arrows are opt-in and either black or white (off by default) */
const ARROW_COLORS = { black: '#10161d', white: '#ffffff' };
function arrowColor(deck){ return (deck && ARROW_COLORS[deck.arrows]) || null; }

let toastTimer = null;
function toast(msg, ms = 2600){
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

async function getJSON(url, opts = {}, timeoutMs = 14000){
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}

function loadImageDim(src, timeoutMs = 16000){
  return new Promise((resolve, reject) => {
    const im = new Image();
    const t = setTimeout(() => { im.src = ''; reject(new Error('timeout')); }, timeoutMs);
    im.onload = () => { clearTimeout(t); resolve({ w: im.naturalWidth || 800, h: im.naturalHeight || 600 }); };
    im.onerror = () => { clearTimeout(t); reject(new Error('load failed')); };
    im.src = src;
  });
}
function blobToDataURL(blob){
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}

/* Resize an image to maxSide px on its longest side and re-encode.
   PNG inputs are scanned for transparency; if found they stay PNG (preserving
   cutout alpha); otherwise the output is JPEG at the given quality.
   Both significantly reduce storage size vs. the raw blob or canvas export. */
function shrinkImage(src, maxSide = 1200, quality = 0.84){
  // an animated GIF keeps every frame: redrawing it on a canvas would freeze it
  if (/^data:image\/gif/i.test(src)) return Promise.resolve(src);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const ratio = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight, 1));
        const w = Math.max(1, Math.round(img.naturalWidth * ratio));
        const h = Math.max(1, Math.round(img.naturalHeight * ratio));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        // Only PNG inputs can have transparency; scan alpha channel to decide format
        let hasAlpha = false;
        if (src.startsWith('data:image/png') || src.startsWith('data:image/webp')){
          const d = ctx.getImageData(0, 0, w, h).data;
          for (let i = 3; i < d.length; i += 4) if (d[i] < 250){ hasAlpha = true; break; }
        }
        resolve(hasAlpha ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', quality));
      } catch (e){ reject(e); }
    };
    img.onerror = () => reject(new Error('shrink: load failed'));
    img.src = src;
  });
}
const scriptCache = {};
function loadScript(url){
  if (!scriptCache[url]) scriptCache[url] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = url; s.onload = res; s.onerror = () => rej(new Error('script load failed'));
    document.head.appendChild(s);
  });
  return scriptCache[url];
}
function downloadText(filename, text, mime = 'text/html'){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function safeName(s){ return (s || 'deck').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'deck'; }
function downloadBlob(filename, blob){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}

/* ================= state & storage ================= */

let settings = { unsplashKey:'', pexelsKey:'', pixabayKey:'', removebgKey:'', photoroomKey:'', anthropicKey:'', googleKey:'', googleCx:'', serperKey:'', bingKey:'', braveKey:'', driveClientId:'' };
try { Object.assign(settings, JSON.parse(localStorage.getItem(LS.settings) || '{}')); } catch (e) {}

const state = {
  deck: null,        // current deck object
  cur: 0,            // current slide index
  sel: null,         // {kind:'img'|'ann', id}
  selMulti: [],      // sel strings forming a multi-selection (group), when length >= 2
};
let viewScale = 1;
let userZoom = 1;   // multiplicative zoom on top of fit-to-window scale
let panelSeedFor = null;
let textScale = 1;   // deck.textScale, applied to default (non-overridden) font sizes while rendering
let truncateMode = false;  // editor-only: chip labels render as clickable words for click-to-cut truncation

function blankSlide(type = 'content'){
  return { id: uid(), type, headline:'', callout:'', figure:'', notes:'',
           theme:null, layout:null, annotations:[], images:[], boxes:{}, texts:[] };
}
/* fill in fields added in later versions so older saved decks keep working */
function migrateDeck(d){
  if (!d || !d.slides) return d;
  for (const s of d.slides){
    if (!s.boxes) s.boxes = {};
    if (!s.texts) s.texts = [];
    if (s.layout === undefined) s.layout = null;
    if (!Array.isArray(s.annotations)) s.annotations = [];
    if (!Array.isArray(s.images)) s.images = [];
    // decks opened from a lecture bundle before these rules: title/takeaway slides keep
    // their own arrangement, and text stays clear of the slide number
    if (s.bundle && !s.bundleFix2){
      s.bundleFix2 = true;
      for (const k of ['headline', 'callout']){
        const b = s.boxes[k];
        if (!b) continue;
        if (s.type === 'title' || s.type === 'takeaway' || s.type === 'section'){ delete b.x; delete b.y; delete b.w; }
        else if (b.x != null && b.x < 80){ b.w = (b.w || 1100) - (80 - b.x); b.x = 80; }
      }
    }
  }
  if (d.fillIn && !d.boardNotes){
    // fill-in decks built before the board-notes layout: move their plain content
    // slides onto it, and refit their drawings to its frame
    for (const s of d.slides) if (isBoardCandidate(s)){
      s.layout = 'notes';
      const z = contentLayout(s).figZones[0];
      s.images.forEach(im => { if (im.draw || !im.cutout) Object.assign(im, fitRect(im.w || 4, im.h || 3, z)); });
    }
    // objectives-style lists show whole lines (they used to be cut at a comma)
    for (const s of d.slides) if (/\b(objectives?|main points|key points|learning goals)\b/i.test(s.headline || ''))
      s.annotations.forEach(a => { if (a.full && a.full.trim()) a.text = a.full.trim(); });
    d.boardNotes = true;
  }
  // repair: a first picture placed while the slide was laid out as "text beside a
  // picture spot" landed in that spot; move it to where its own layout wants it
  for (const s of d.slides){
    if (s.type !== 'content' || s.images.length !== 1) continue;
    const lay = effContentLayout(s), im = s.images[0];
    if (!PICTURE_FIRST.includes(lay) || im.cutout || im.draw) continue;
    const inSpot = im.x >= 670 && im.x + im.w <= 1210 && im.y >= 150 && im.y + im.h <= 660;
    if (lay === 'cinematic' && !(im.x === 0 && im.y === 0 && im.w === 1280)) Object.assign(im, { x: 0, y: 0, w: 1280, h: 720 });
    else if (lay !== 'cinematic' && inSpot) Object.assign(im, fitRect(im.w, im.h, contentLayout(s).figZones[0]));
  }
  d.slides.forEach(flowBlocks);      // decks saved before the text-block typography
  if (d.background === undefined) d.background = null;
  if (!d.frame) d.frame = false;
  if (!d.motion) d.motion = false;
  if (!d.arrows) d.arrows = 'none';
  if (!d.textScale) d.textScale = 1;
  return d;
}
/* content slides that read as board notes in a fill-in deck: no layout chosen,
   or the automatic figure-with-labels one */
function isBoardCandidate(s){
  return s.type === 'content' && (!s.layout || s.layout === 'annotated');
}
function newDeck(){
  return { id: uid(), title:'', presenter:'', date:'', designNotes:'', accent:'indigo', slides:[], background:null, frame:true, motion:false, arrows:'none', textScale:1 };
}
function cur(){ return state.deck ? state.deck.slides[state.cur] : null; }
function palette(deck){ return deck.look ? posterPal(deck) : PALETTES[deck.accent] || PALETTES.indigo; }
function isDark(slide){ return slide.theme ? slide.theme === 'dark' : slide.type !== 'content'; }

function deckIndex(){
  try { return JSON.parse(localStorage.getItem(LS.index) || '[]'); } catch (e) { return []; }
}
// no cap: every deck must stay reachable (an old 100-entry cap silently hid decks)
function saveIndex(idx){ localStorage.setItem(LS.index, JSON.stringify(idx)); }
function folders(){
  try { return JSON.parse(localStorage.getItem(LS.folders) || '[]'); } catch (e) { return []; }
}
function saveFolders(f){ localStorage.setItem(LS.folders, JSON.stringify(f)); }

let saveStatus = 'ok';   // 'pending' | 'ok' | 'failed'

function updateSaveBtn(){
  const btn = $('#btn-save');
  if (!btn) return;
  if (!state.deck){ btn.hidden = true; return; }
  btn.hidden = false;
  if (saveStatus === 'failed'){
    btn.textContent = '⚠ Save failed'; btn.title = 'Storage may be full — click to retry';
    btn.classList.add('save-failed'); btn.classList.remove('save-pending');
  } else if (saveStatus === 'pending'){
    btn.textContent = '● Saving…'; btn.title = 'Saving…';
    btn.classList.add('save-pending'); btn.classList.remove('save-failed');
  } else {
    btn.textContent = '✓ Saved'; btn.title = 'All changes saved';
    btn.classList.remove('save-pending', 'save-failed');
  }
}

async function saveDeckNow(){
  const d = state.deck;
  if (!d || BUNDLE_WORKER) return;
  const here = folderHere();                  // a deck's first save files it in the folder it was made from
  try {
    await putDeck(d);
    const all = deckIndex();
    const prev = all.find(e => e.id === d.id);
    const idx = all.filter(e => e.id !== d.id);
    idx.unshift({ id: d.id, title: d.title || 'Untitled deck', updated: Date.now(),
                  count: d.slides.length, folder: prev ? (prev.folder || null) : here,
                  starred: prev ? !!prev.starred : false });
    saveIndex(idx);
    localStorage.setItem(LS.current, d.id);
    saveStatus = 'ok';
    // auto-sync to Drive if already authenticated (silent, no popup)
    if (settings.driveClientId && _driveToken && Date.now() < _driveTokenExpiry) _driveAutoSave();
  } catch (e) {
    saveStatus = 'failed';
    toast('Could not save — please try exporting your deck');
  }
  updateSaveBtn();
}
const save = debounce(saveDeckNow, 400);

/* persist a brand-new deck (not the currently open one) to storage and the
   deck index — used by batch outline import, which creates several decks
   without switching the editor away from the home screen */
async function saveNewDeck(d, folder = null){
  await putDeck(d);
  const idx = deckIndex();
  idx.unshift({ id: d.id, title: d.title || 'Untitled deck', updated: Date.now(),
                count: d.slides.length, folder });
  saveIndex(idx);
}

async function loadDeck(id){
  try {
    let raw = await IDB.get(LS.deck(id));
    // fall back to localStorage for decks saved before IDB migration
    if (!raw) raw = localStorage.getItem(LS.deck(id));
    return raw ? migrateDeck(JSON.parse(raw)) : null;
  } catch (e) { return null; }
}
async function deleteDeck(id){
  await IDB.del(LS.deck(id));
  localStorage.removeItem(LS.deck(id)); // remove legacy copy too
  localStorage.setItem(LS.index, JSON.stringify(deckIndex().filter(e => e.id !== id)));
}

/* ================= storage safety: recovery, persistence, backups =================
   Decks live in this browser (IndexedDB + a localStorage index), which the
   browser may clear. Three layers keep work safe:
   1. recoverOrphanDecks — any deck in storage but missing from the index is
      put back on the home screen (an old 100-deck cap used to hide them).
   2. navigator.storage.persist — asks the browser to exempt us from cleanup.
   3. backups — an auto-backup folder (Chrome/Edge: every save is copied there
      as a .json file; pick a Google Drive for desktop folder and it reaches the
      cloud too) plus a downloadable .zip, and a merge-safe restore. */

// every deck write goes through here: stamps the save time, then queues a backup
async function putDeck(d){
  d.savedAt = Date.now();
  await IDB.set(LS.deck(d.id), JSON.stringify(d));
  backupQueue(d.id);
}

async function recoverOrphanDecks(){
  const idx = deckIndex();
  const known = new Set(idx.map(e => e.id));
  const prefix = LS.deck('');
  let keys = [];
  try { keys = (await IDB.keys()).filter(k => typeof k === 'string' && k.startsWith(prefix)); } catch (e){}
  const legacy = Object.keys(localStorage).filter(k => k.startsWith(prefix));
  let n = 0;
  for (const key of new Set([...keys, ...legacy])){
    const id = key.slice(prefix.length);
    if (!id || known.has(id)) continue;
    if (localStorage.getItem(key) && !keys.includes(key)){
      try { await IDB.set(key, localStorage.getItem(key)); localStorage.removeItem(key); } catch (e){}
    }
    const d = await loadDeck(id);
    if (!d || !Array.isArray(d.slides)) continue;
    idx.push({ id, title: d.title || 'Untitled deck', updated: d.savedAt || 0,
               count: d.slides.length, folder: null, starred: false });
    known.add(id);
    n++;
  }
  if (n) saveIndex(idx);
  return n;
}

let storagePersisted = null;
async function ensurePersistentStorage(){
  if (!navigator.storage || !navigator.storage.persist) return (storagePersisted = null);
  try {
    storagePersisted = (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch (e){ storagePersisted = null; }
  return storagePersisted;
}

/* ---- auto-backup folder (File System Access API, Chrome/Edge) ---- */
const BK_HANDLE = 'lectureflow.backupDir';     // IndexedDB: the chosen folder's handle
const BK_META = 'lectureflow.backupMeta';      // localStorage: { lastAt, lastDownloadAt, folder }
const BK_LIBRARY_FILE = '_library.json';
let backupDir = null, backupPerm = 'none', backupNames = null, backupErr = '';
const backupPending = new Set();
function backupMeta(){ try { return JSON.parse(localStorage.getItem(BK_META) || '{}'); } catch (e){ return {}; } }
function setBackupMeta(patch){ localStorage.setItem(BK_META, JSON.stringify({ ...backupMeta(), ...patch })); }
function backupSupported(){ return typeof window.showDirectoryPicker === 'function'; }
function backupReady(){ return !!backupDir && backupPerm === 'granted'; }

async function backupInit(){
  if (!backupSupported()) return updateBackupUI();
  try { backupDir = await IDB.get(BK_HANDLE); } catch (e){ backupDir = null; }
  if (backupDir){
    try { backupPerm = await backupDir.queryPermission({ mode: 'readwrite' }); } catch (e){ backupPerm = 'prompt'; }
  }
  updateBackupUI();
  if (backupReady()) backupCatchUp();
}
function backupFileName(d){ return `${safeName(d.title || 'Untitled deck')} [${d.id}].json`; }
async function backupListing(){
  if (backupNames) return backupNames;
  backupNames = new Map();
  for await (const [name, h] of backupDir.entries()){
    const m = h.kind === 'file' && name.match(/\[([^\]]+)\]\.json$/);
    if (m) backupNames.set(m[1], name);
  }
  return backupNames;
}
async function backupWriteFile(name, text){
  const fh = await backupDir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
}
function libraryPayload(){
  let templates = [], taste = null;
  try { templates = JSON.parse(localStorage.getItem(LS.templates) || '[]'); } catch (e){}
  try { taste = JSON.parse(localStorage.getItem(LS.taste) || 'null'); } catch (e){}
  // deliberately no API keys: backup files may be synced/shared
  return JSON.stringify({ app: 'LectureFlow', version: 1, savedAt: Date.now(),
    index: deckIndex(), folders: folders(), templates, taste, courses: loadCourses() }, null, 1);
}
async function backupWriteDeckId(id){
  const raw = await IDB.get(LS.deck(id));
  if (!raw) return false;
  let d;
  try { d = JSON.parse(raw); } catch (e){ return false; }
  const names = await backupListing();
  const name = backupFileName(d);
  await backupWriteFile(name, raw);
  const prev = names.get(id);
  if (prev && prev !== name){ try { await backupDir.removeEntry(prev); } catch (e){} }   // deck was renamed
  names.set(id, name);
  return true;
}
let backupTimer = null;
function backupQueue(id){
  if (!backupDir) return;
  backupPending.add(id);
  clearTimeout(backupTimer);
  backupTimer = setTimeout(backupFlush, 4000);   // batch rapid edits into one write
}
let backupFlushing = false;
async function backupFlush(){
  if (!backupReady() || backupFlushing || !backupPending.size){ updateBackupUI(); return; }
  backupFlushing = true;
  try {
    for (const id of [...backupPending]){
      await backupWriteDeckId(id);
      backupPending.delete(id);
    }
    await backupWriteFile(BK_LIBRARY_FILE, libraryPayload());
    setBackupMeta({ lastAt: Date.now() });
    backupErr = '';
  } catch (e){
    backupErr = e && e.name === 'NotAllowedError' ? 'permission' : (e.message || 'write failed');
    if (backupErr === 'permission') backupPerm = 'prompt';
  } finally {
    backupFlushing = false;
    updateBackupUI();
  }
}
/* after reconnecting: back up every deck saved since the last successful backup */
async function backupCatchUp(){
  const since = backupMeta().lastAt || 0;
  for (const e of deckIndex()) if (!since || (e.updated || 0) > since) backupPending.add(e.id);
  if (backupPending.size) await backupFlush();
}
async function backupEverything(onProgress){
  if (!backupReady()) return 0;
  let n = 0;
  const ids = deckIndex().map(e => e.id);
  for (const id of ids){
    n++;
    if (onProgress) onProgress(`Backing up ${n} of ${ids.length}…`);
    try { await backupWriteDeckId(id); } catch (e){ backupErr = e.message || 'write failed'; }
  }
  await backupWriteFile(BK_LIBRARY_FILE, libraryPayload());
  setBackupMeta({ lastAt: Date.now() });
  updateBackupUI();
  return n;
}
async function backupChooseFolder(){
  let dir;
  try { dir = await window.showDirectoryPicker({ id: 'lectureflow-backup', mode: 'readwrite', startIn: 'documents' }); }
  catch (e){ return false; }   // cancelled
  // keep things tidy: back up into a "LectureFlow backups" subfolder of whatever was picked
  if (dir.name !== 'LectureFlow backups') dir = await dir.getDirectoryHandle('LectureFlow backups', { create: true });
  backupDir = dir;
  backupPerm = 'granted';
  backupNames = null;
  await IDB.set(BK_HANDLE, dir);
  setBackupMeta({ folder: dir.name, lastAt: 0 });
  return true;
}
async function backupResume(){
  if (!backupDir) return openBackupModal();
  try { backupPerm = await backupDir.requestPermission({ mode: 'readwrite' }); } catch (e){ backupPerm = 'prompt'; }
  updateBackupUI();
  if (backupReady()){ await backupCatchUp(); toast('Backups resumed — everything is up to date'); }
}

/* ---- download / restore ---- */
async function downloadFullBackup(){
  const JSZip = await ensureJSZip();
  const zip = new JSZip();
  const idx = deckIndex();
  let n = 0;
  for (const e of idx){
    const raw = await IDB.get(LS.deck(e.id));
    if (!raw) continue;
    zip.file('decks/' + `${safeName(e.title || 'Untitled deck')} [${e.id}].json`, raw);
    n++;
  }
  zip.file(BK_LIBRARY_FILE, libraryPayload());
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `LectureFlow-backup-${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  setBackupMeta({ lastDownloadAt: Date.now() });
  updateBackupUI();
  return n;
}
/* merge a backup (a .zip download, or .json files picked from the backup folder)
   into this browser. Never replaces a local deck with an older copy. */
async function restoreFromFiles(files){
  const decks = [];
  let library = null;
  for (const f of files){
    if (/\.zip$/i.test(f.name)){
      const zip = await (await ensureJSZip()).loadAsync(await f.arrayBuffer());
      for (const name of Object.keys(zip.files)){
        if (zip.files[name].dir || !/\.json$/i.test(name)) continue;
        const text = await zip.files[name].async('string');
        if (name.endsWith(BK_LIBRARY_FILE)){ try { library = JSON.parse(text); } catch (e){} }
        else decks.push(text);
      }
    } else if (/\.json$/i.test(f.name)){
      const text = await f.text();
      if (f.name === BK_LIBRARY_FILE){ try { library = JSON.parse(text); } catch (e){} }
      else decks.push(text);
    }
  }
  const idx = deckIndex();
  const libIdx = (library && Array.isArray(library.index)) ? library.index : [];
  let added = 0, updated = 0, kept = 0;
  for (const raw of decks){
    let d;
    try { d = JSON.parse(raw); } catch (e){ continue; }
    if (!d || !d.id || !Array.isArray(d.slides)) continue;
    const libEntry = libIdx.find(e => e.id === d.id);
    const backupTime = d.savedAt || (libEntry && libEntry.updated) || 0;
    const local = idx.find(e => e.id === d.id);
    const localRaw = await IDB.get(LS.deck(d.id));
    if (localRaw){
      let localTime = local ? local.updated || 0 : 0;
      try { localTime = Math.max(localTime, JSON.parse(localRaw).savedAt || 0); } catch (e){}
      if (localRaw === raw || localTime >= backupTime){ kept++; continue; }   // local is same or newer
      updated++;
    } else added++;
    await IDB.set(LS.deck(d.id), raw);
    const entry = { id: d.id, title: d.title || 'Untitled deck', updated: backupTime || Date.now(),
      count: d.slides.length, folder: (local && local.folder) || (libEntry && libEntry.folder) || null,
      starred: !!((local && local.starred) || (libEntry && libEntry.starred)) };
    const at = idx.findIndex(e => e.id === d.id);
    if (at >= 0) idx[at] = entry; else idx.push(entry);
    backupQueue(d.id);
  }
  saveIndex(idx);
  if (library){
    const fs = folders();
    for (const f of library.folders || []) if (f && f.id && !fs.some(x => x.id === f.id)) fs.push(f);
    saveFolders(fs);
    let tpl = [];
    try { tpl = JSON.parse(localStorage.getItem(LS.templates) || '[]'); } catch (e){}
    const seen = new Set(tpl.map(t => JSON.stringify(t)));
    for (const t of library.templates || []) if (!seen.has(JSON.stringify(t))) tpl.push(t);
    saveTemplates(tpl);
    // course plans: keep whichever copy of each was changed last
    if (Array.isArray(library.courses)){
      const mine = loadCourses();
      for (const c of library.courses){
        if (!c || !c.id) continue;
        const at = mine.findIndex(x => x.id === c.id);
        if (at < 0) mine.push(c);
        else if ((c.updatedAt || 0) > (mine[at].updatedAt || 0)) mine[at] = c;
      }
      saveCourses(mine);
    }
  }
  return { added, updated, kept, found: decks.length };
}

/* ---- UI ---- */
function agoText(t){
  if (!t) return 'never';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' days ago';
}
function backupState(){
  const m = backupMeta();
  if (backupDir && backupPerm === 'granted' && !backupErr)
    return { level: 'ok', text: `💾 Backed up ${agoText(m.lastAt)}`, tip: `Every save is copied to your “${m.folder || 'backup'}” folder` };
  if (backupDir)
    return { level: 'warn', text: '💾 Backup paused, click to resume', tip: 'The browser needs your OK again to write to the backup folder' };
  if (m.lastDownloadAt && Date.now() - m.lastDownloadAt < 14 * 86400000)
    return { level: 'ok', text: `💾 Backup downloaded ${agoText(m.lastDownloadAt)}`, tip: 'Set up a backup folder so this happens automatically' };
  return { level: 'bad', text: '⚠ No backup yet, set one up', tip: 'Your decks only live in this browser right now' };
}
function updateBackupUI(){
  const st = backupState();
  const chip = $('#backup-chip');
  if (chip){ chip.textContent = st.text; chip.title = st.tip; chip.dataset.level = st.level; }
  const resume = $('#btn-backup-resume');
  if (resume) resume.hidden = !(backupDir && !backupReady());
  if ($('#backup-modal') && $('#backup-modal').open) renderBackupModal();
}
function backupModalStatus(msg, err){
  const s = $('#backup-status');
  s.hidden = !msg;
  s.textContent = msg || '';
  s.classList.toggle('err', !!err);
}
async function renderBackupModal(){
  const m = backupMeta();
  const lines = [];
  lines.push(storagePersisted === true
    ? '✓ This browser has agreed to keep LectureFlow’s data (it won’t clear it to free space).'
    : storagePersisted === false
      ? '⚠ This browser hasn’t agreed to keep LectureFlow’s data permanently, so it may clear it if space runs low (Chrome decides this itself; bookmarking the page and using it often helps). A backup folder protects you either way.'
      : 'This browser can’t promise to keep data permanently, so a backup matters.');
  try {
    const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
    if (est && est.usage != null){
      const mb = est.usage / 1048576;
      lines.push(`Decks, images and textbook figures use ${mb < 10 ? mb.toFixed(1) : mb.toFixed(0)} MB of this browser’s storage.`);
    }
  } catch (e){}
  $('#backup-health').textContent = lines.join(' ');
  const f = $('#backup-folder-state');
  if (!backupSupported()){
    f.textContent = 'Automatic folder backups need Chrome or Edge. In this browser, use Download a full backup below every week or so.';
    $('#backup-choose').hidden = true; $('#backup-now').hidden = true; $('#backup-resume2').hidden = true;
  } else if (!backupDir){
    f.textContent = 'Not set up. Choose a folder and every deck will be copied there each time it saves.';
    $('#backup-choose').hidden = false; $('#backup-choose').textContent = 'Choose backup folder…';
    $('#backup-now').hidden = true; $('#backup-resume2').hidden = true;
  } else {
    f.textContent = backupReady()
      ? `On. Saving into “${m.folder || backupDir.name}”. Last backup: ${agoText(m.lastAt)}.${backupErr ? ' Last attempt failed: ' + backupErr : ''}`
      : `Paused. The browser needs your OK again to write to “${m.folder || backupDir.name}”.`;
    $('#backup-choose').hidden = false; $('#backup-choose').textContent = 'Change folder…';
    $('#backup-now').hidden = !backupReady(); $('#backup-resume2').hidden = backupReady();
  }
  $('#backup-download-state').textContent = m.lastDownloadAt ? `Last downloaded ${agoText(m.lastDownloadAt)}.` : '';
}
async function openBackupModal(){
  backupModalStatus('');
  await renderBackupModal();
  $('#backup-modal').showModal();
}

/* ================= outline parser ================= */

function normType(s){
  s = (s || '').toLowerCase();
  if (/title|cover|intro/.test(s))                                return 'title';
  if (/road|agenda|overview|outline|journey|map/.test(s))         return 'roadmap';
  if (/section|divider|chapter|part/.test(s))                     return 'section';
  if (/take|summar|recap|conclu|closing|key/.test(s))             return 'takeaway';
  return 'content';
}

/* map a free-text LAYOUT: hint to a content-layout key (or null if unrecognized,
   in which case effContentLayout() picks the default) */
function normLayoutName(s, type){
  s = (s || '').toLowerCase().trim();
  // structure slides have their own variants
  if (type === 'title') return /cent/.test(s) ? 'titleCenter' : /left/.test(s) ? 'titleLeft' : null;
  if (type === 'section') return /cent/.test(s) ? 'sectionCenter' : /left/.test(s) ? 'sectionLeft' : null;
  if (type === 'takeaway') return /quote/.test(s) ? 'takeawayQuote' : /cent/.test(s) ? 'takeawayCenter' : null;
  if (/board|^notes$|fill.?in/.test(s)) return 'notes';
  if (/^annotated|^default$/.test(s)) return 'annotated';
  if (/^galler/.test(s)) return 'gallery';
  if (/\btable\b|chalk table|matrix|rows and columns/.test(s)) return 'table';
  if (/compar|versus|vs\b|two col|contrast/.test(s)) return 'comparison';
  if (/time|step|process|sequence|chronolog|stages?/.test(s)) return 'timeline';
  if (/quote|pull|epigraph/.test(s)) return 'quote';
  if (/statement|big idea|hero/.test(s)) return 'statement';
  if (/figure left/.test(s)) return 'figureLeft';
  if (/figure right/.test(s)) return 'figureRight';
  if (/scene|cut.?outs?|floating/.test(s)) return 'scene';
  if (/profile|taxon|group card/.test(s)) return 'profile';
  if (/galler|grid|multi.?image|figure grid/.test(s)) return 'figureGrid';
  if (/cinematic|full.?bleed|edge/.test(s)) return 'cinematic';
  if (/cards?/.test(s)) return 'cards';
  if (/spotlight/.test(s)) return 'spotlight';
  if (/band/.test(s)) return 'bandTop';
  if (/panel/.test(s)) return 'panels';
  const valid = LAYOUTS.content.map(l => l.key);
  return valid.includes(s) ? s : null;
}

function accentFromNotes(notes){
  const s = (notes || '').toLowerCase();
  if (/ocean|sea\b|blue|water|sky|marine|cool/.test(s))           return 'ocean';
  if (/forest|green|nature|bio|plant|eco/.test(s))                return 'forest';
  if (/warm|amber|orange|sunset|fire|energy|autumn/.test(s))      return 'ember';
  if (/plum|purple|violet|magenta|pink|creative/.test(s))         return 'plum';
  if (/slate|gr[ae]y|mono|minimal|neutral/.test(s))               return 'slate';
  return 'indigo';
}

/* compress a point to a short annotation phrase */
function shortenPoint(t){
  t = t.trim().replace(/\s+/g, ' ');
  let s = t.split(/\s+[—–]\s+|[;:]/)[0];
  const words = s.split(' ');
  if (words.length > 8){
    const clause = s.split(',')[0];
    const cw = clause.split(' ');
    s = (cw.length >= 3 && cw.length <= 8) ? clause : words.slice(0, 8).join(' ');
  }
  // don't end a label on a dangling connective
  const STOP = /^(a|an|the|of|to|in|on|at|by|for|and|or|with|from|into|over|under|as|is|are|was|were|that|which|their|its)$/i;
  const w2 = s.split(' ');
  while (w2.length > 2 && STOP.test(w2[w2.length - 1])) w2.pop();
  s = w2.join(' ').replace(/[.,]\s*$/, '');
  return s;
}

/* Replace em dashes (and spaced en dashes / " -- ") with commas so labels read
   as flowing clauses. Number ranges like "1979–1980" are left intact, and the
   result is tidied so we don't leave doubled or dangling punctuation. */
function deEmDash(s){
  if (s == null) return s;
  return String(s)
    .replace(/\s*—\s*/g, ', ')   // — em dash
    .replace(/\s+–\s+/g, ', ')   // – en dash, only when spaced (keeps numeric ranges)
    .replace(/ +-{2,} +/g, ', ')      // spaced "--" used as a dash
    .replace(/ +,/g, ',')             // stray space before a comma
    .replace(/,\s*,/g, ', ')          // collapse doubled commas
    .replace(/([.!?;:]),/g, '$1')     // ".," → "."
    .replace(/[ ,]+$/g, '')           // trailing comma/space
    .trim();
}

/* a deep copy of the deck with every piece of visible text run through deEmDash
   — used at export time so nobody has to see an em dash in the output */
function deEmDashDeck(deck){
  const d = JSON.parse(JSON.stringify(deck));
  const fix = s => (typeof s === 'string' ? deEmDash(s) : s);
  d.title = fix(d.title); d.designNotes = fix(d.designNotes);
  (d.overlays || []).forEach(o => { o.text = fix(o.text); });
  for (const s of (d.slides || [])){
    s.headline = fix(s.headline); s.callout = fix(s.callout);
    s.figure = fix(s.figure); s.notes = fix(s.notes);
    (s.annotations || []).forEach(a => { a.text = fix(a.text); a.full = fix(a.full); a.orig = fix(a.orig); });
    (s.texts || []).forEach(t => { t.text = fix(t.text); });
    (s.blocks || []).forEach(b => { b.headline = fix(b.headline); b.body = fix(b.body); });
    (s.images || []).forEach(im => { if (im.desc) im.desc = fix(im.desc); });
    if (Array.isArray(s.table)) s.table = s.table.map(row => row.map(fix));
  }
  return d;
}
/* the deck as it should be exported — em-dash-screened unless turned off */
function forExport(deck){
  let d = settings.dedashExport !== false ? deEmDashDeck(deck) : deck;
  // ordinary exports show fill-in text in full
  if (deck.fillIn){ if (d === deck) d = JSON.parse(JSON.stringify(deck)); stripFillsDeck(d); }
  return d;
}
function stripFillsDeck(d){
  for (const s of d.slides || []){
    s.headline = stripFill(s.headline); s.callout = stripFill(s.callout);
    (s.annotations || []).forEach(a => { a.text = stripFill(a.text); a.full = stripFill(a.full); a.orig = stripFill(a.orig); });
    (s.texts || []).forEach(t => { t.text = stripFill(t.text); });
    (s.blocks || []).forEach(b => { b.headline = stripFill(b.headline); b.body = stripFill(b.body); });
    if (Array.isArray(s.table)) s.table = s.table.map(row => row.map(stripFill));
  }
  d.fillView = 'full';
  return d;
}
/* one version of a fill-in deck for export: same slides, same layout, a view */
function fillVariant(deck, view){
  const d = settings.dedashExport !== false ? deEmDashDeck(deck) : JSON.parse(JSON.stringify(deck));
  d.fillView = view;
  return d;
}

/* a "clean" copy for a minimal, label-free version of the slides: on figure
   slides the chip/label annotations are hidden, leaving just the headline, the
   images, and the one key takeaway at the bottom. A deep clone — the original
   deck is never changed. */
function cleanDeck(deck){
  const d = JSON.parse(JSON.stringify(deck));
  for (const s of d.slides){
    // these slides get projected on a whiteboard and written over: drop the HD
    // background to plain white on the content slides. Title, roadmap, section
    // and takeaway/recap slides keep it (nothing gets written on those).
    if (s.type === 'content'){ s.noBg = true; s.theme = 'light'; }
    if (s.type !== 'content') continue;
    // text blocks: only each point's heading stays, the rest is written in class
    // (a quiz or wrap-up keeps its questions and points; a bare "01" keeps its body)
    if ((s.blocks || []).length && !s.fromTakeaway){
      s.blocks.forEach(b => { if (stripFill(b.headline || '').trim() && !/^\s*\d{1,3}[.)]?\s*$/.test(b.headline)) b.body = ''; });
      s.texts = [];                       // labels on the pictures are written in too
    }
    const style = contentLayout(s).annStyle;
    if (!['label', 'card', 'list'].includes(style)) continue;   // only figure-label styles; leave panels/tables/timelines
    const anns = s.annotations || [];
    if (!anns.length) continue;
    // keep a takeaway line at the bottom: use the callout, else promote the last label
    if (!(s.callout && s.callout.trim()) && style === 'label'){
      const last = anns[anns.length - 1];
      s.callout = (last.full || last.text || '').trim();
    }
    s.annotations = [];
  }
  return d;
}

function parseOutline(text){
  const dedash = settings.dedashOutline !== false;   // on by default
  const fix = dedash ? deEmDash : (x => x);
  const deck = newDeck();
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let s = null;            // current slide
  let mode = null;         // 'points' | 'notes' | null
  let inHeader = true;

  const F = {
    type:     /^type\s*[:\-]\s*(.+)$/i,
    headline: /^(?:headline|heading|title)\s*[:\-]\s*(.+)$/i,
    layout:   /^(?:layout|format)\s*[:\-]\s*(.+)$/i,
    points:   /^(?:points|bullets|content)\s*[:\-]?\s*(.*)$/i,
    callout:  /^(?:callout|highlight|quote|stat)\s*[:\-]\s*(.+)$/i,
    figure:   /^(?:figure|image|visual|img|photo)\s*[:\-]\s*(.+)$/i,
    notes:    /^(?:speaker\s*notes?|notes?)\s*[:\-]\s*(.*)$/i,
    roots:    /^(?:roots?|etymology)\s*[:\-]\s*(.+)$/i,
    say:      /^(?:say|pronunciation|pronounce)\s*[:\-]\s*(.+)$/i,
    draw:     /^draw(?:ing)?\s*[:\-]\s*(.+)$/i,
  };
  const BULLET = /^[-*•·▪]\s+(.+)$/;
  const NUMPT  = /^\d+[\.\)]\s+(.+)$/;
  const SLIDE  = /^(?:slide\s*)?(\d+)\s*[\.\):]\s*(.*)$/i;
  const H2     = /^##+\s+(.+)$/;

  const startSlide = (headline) => {
    s = blankSlide();
    s.points = [];
    if (headline) s.headline = headline.trim();
    deck.slides.push(s);
    mode = null;
    inHeader = false;
  };
  const handleField = (line) => {
    let m;
    if ((m = line.match(F.type)))     { s.type = normType(m[1]); mode = null; return true; }
    if ((m = line.match(F.headline))) { s.headline = m[1].trim(); mode = null; return true; }
    if ((m = line.match(F.layout)))   { s.layout = normLayoutName(m[1], s.type); mode = null; return true; }
    if ((m = line.match(F.points)))   { mode = 'points'; const rest = m[1].trim();
                                        if (rest && !/^$/.test(rest)) { const b = rest.match(BULLET); s.points.push(b ? b[1] : rest); }
                                        return true; }
    if ((m = line.match(F.callout)))  { s.callout = m[1].trim(); mode = null; return true; }
    if ((m = line.match(F.figure)))   { s.figure = m[1].trim(); mode = null; return true; }
    if ((m = line.match(F.roots)))    { s.roots = m[1].trim(); mode = null; return true; }
    if ((m = line.match(F.draw)))     { s.draw = m[1].trim(); mode = null; return true; }
    if ((m = line.match(F.say)))      { s.say = m[1].trim().replace(/^\(\s*|\s*\)$/g, ''); mode = null; return true; }
    if ((m = line.match(F.notes)))    { s.notes = (s.notes ? s.notes + '\n' : '') + m[1]; mode = 'notes'; return true; }
    return false;
  };

  for (const raw of lines){
    const line = raw.trim();
    if (!line){ if (mode === 'notes' && s) s.notes += '\n'; continue; }

    if (/^-{3,}$/.test(line)){ s = null; mode = null; inHeader = false; continue; }

    let m;
    if ((m = line.match(H2))){ startSlide(m[1]); continue; }
    if ((m = line.match(SLIDE))){
      const n = parseInt(m[1], 10);
      const isNext = n === deck.slides.length + 1;
      if (mode !== 'points' || isNext){
        const rest = (m[2] || '').trim();
        startSlide('');
        s.srcNum = n;
        if (rest && !handleField(rest)) s.headline = rest;
        continue;
      }
      // otherwise: a numbered point inside POINTS
    }

    if (inHeader){
      if ((m = line.match(/^#\s+(.+)$/)))                                { deck.title = m[1].trim(); continue; }
      if ((m = line.match(/^title\s*[:\-]\s*(.+)$/i)))                   { deck.title = m[1].trim(); continue; }
      if ((m = line.match(/^(?:presenter|presented by|by|speaker|author|instructor|teacher)\s*[:\-]\s*(.+)$/i)))
                                                                         { deck.presenter = m[1].trim(); continue; }
      if ((m = line.match(/^date\s*[:\-]\s*(.+)$/i)))                    { deck.date = m[1].trim(); continue; }
      if ((m = line.match(/^mode\s*[:\-]\s*(.+)$/i))){ if (/fill/i.test(m[1])) deck.fillIn = true; continue; }
      if ((m = line.match(/^projector\s*(?:theme|look)?\s*[:\-]\s*(.+)$/i))){ deck.projectorTheme = /dark/i.test(m[1]) ? 'dark' : 'light'; continue; }
      if ((m = line.match(/^presenter\s*(?:style|look)\s*[:\-]\s*(.+)$/i))){ deck.presenterStyle = /projector|match|light/i.test(m[1]) ? 'projector' : 'normal'; continue; }
      if (/^reading\s*:/i.test(line)) continue;
      if ((m = line.match(/^(?:design(?:\s*notes?)?|style|look|theme|vibe|notes?)\s*[:\-]\s*(.+)$/i)))
                                                                         { deck.designNotes += (deck.designNotes ? ' ' : '') + m[1].trim(); continue; }
      if (!deck.title){ deck.title = line; continue; }
      deck.designNotes += (deck.designNotes ? ' ' : '') + line;
      continue;
    }

    if (!s) startSlide('');
    if (handleField(line)) continue;

    if ((m = line.match(BULLET)) || (mode === 'points' && (m = line.match(NUMPT)))){
      s.points.push(m[1].trim()); mode = 'points'; continue;
    }
    if (mode === 'notes'){ s.notes += '\n' + line; continue; }
    if (mode === 'points' && s.points.length){ s.points[s.points.length - 1] += ' ' + line; continue; }
    if (!s.headline){ s.headline = line; continue; }
    s.notes = (s.notes ? s.notes + '\n' : '') + line;
  }

  // post-process
  deck.title = deck.title || 'Untitled deck';
  deck.accent = accentFromNotes(deck.designNotes + ' ' + deck.title);
  // fill-in mode: [[text]] is written on the board. Without "Mode: fill-in" the
  // brackets just disappear. HEADLINE, NOTES and FIGURE never take blanks.
  const fills = !!deck.fillIn;
  if (fills && !deck.projectorTheme) deck.projectorTheme = 'light';
  if (fills){ deck.boardNotes = true; for (const sl of deck.slides) if (sl.type === 'content' && !sl.layout) sl.layout = 'notes'; }
  deck.fillWarnings = [];
  const unfill = (sl, key, label) => {
    if (typeof sl[key] === 'string' && /\[\[|\]\]/.test(sl[key])){
      sl[key] = stripFill(sl[key]);
      if (fills) deck.fillWarnings.push({ id: sl.id, msg: `${label} can't have a blank; brackets removed` });
    }
  };
  deck.title = stripFill(deck.title);
  for (const sl of deck.slides){
    unfill(sl, 'headline', 'HEADLINE'); unfill(sl, 'notes', 'NOTES'); unfill(sl, 'figure', 'FIGURE');
    if (!fills){ sl.callout = stripFill(sl.callout); sl.points = (sl.points || []).map(stripFill); }
    // title slide POINTS = the course outcomes this lecture serves: plain, never blanks
    if (sl.type === 'title' && (sl.points || []).some(t => /\[\[|\]\]/.test(t))){
      sl.points = sl.points.map(stripFill);
      if (fills) deck.fillWarnings.push({ id: sl.id, msg: 'Course outcomes on the title slide can\'t have blanks; brackets removed' });
    }
    if (sl.headline) sl.headline = fix(sl.headline);
    if (sl.callout)  sl.callout  = fix(sl.callout);
    if (sl.figure)   sl.figure   = fix(sl.figure);
    if (sl.notes)    sl.notes    = fix(sl.notes);
    // keep whole lines where a cut-off reads wrong: scene names, quiz questions,
    // wrap-up sentences and the lecture objectives
    const isScene = sl.layout === 'scene' || sl.type === 'takeaway' || sl.type === 'title' || /\b(objectives?|main points|key points|learning goals)\b/i.test(sl.headline || '');
    sl.annotations = (sl.points || []).map(raw => {
      // "Label | what to picture" — the part after | is the image subject to search for
      const bar = raw.split(/\s+\|\s+/);
      const pt = fix(bar[0]);
      const subject = bar[1] ? fix(bar[1]).trim() : '';
      // scene labels are names ("Sea urchins"), keep them whole rather than compressing
      // a line with a blank stays whole: cutting it would cut the blank
      const short = (isScene || hasFill(pt)) ? pt.trim() : shortenPoint(pt);
      const a = { id: uid(), text: short, full: pt, orig: pt, x: null, y: null };
      if (subject) a.subject = stripFill(subject);
      return a;
    });
    const detail = sl.annotations.filter(a => a.full.trim() !== a.text.trim());
    if (detail.length && sl.type === 'content'){
      sl.notes = (sl.notes ? sl.notes.trim() + '\n\n' : '') +
        'Point details:\n' + detail.map(a => '• ' + a.full).join('\n');
    }
    delete sl.points;
  }
  if (deck.slides.length && !deck.slides.some(sl => sl.type === 'title')){
    const t = blankSlide('title');
    t.headline = deck.title;
    t.annotations = [];
    deck.slides.unshift(t);
  }
  return deck;
}

/* ================= deck → outline (export) ================= */

// reverse of normLayoutName: content-layout key -> LAYOUT: text that
// normLayoutName maps back to the same key, for round-tripping
const LAYOUT_TO_OUTLINE = {
  cinematic: 'cinematic', cards: 'cards', figureLeft: 'figure left', figureRight: 'figure right',
  spotlight: 'spotlight', bandTop: 'band', panels: 'panels', comparison: 'comparison',
  table: 'table', timeline: 'timeline', statement: 'statement', quote: 'quote', gallery: 'gallery', figureGrid: 'figure grid',
  scene: 'scene', profile: 'profile',
};

// drop the auto-generated "Point details:" block — it's regenerated from
// POINTS on re-parse, so exporting it too would duplicate it
function stripPointDetails(notes){
  return (notes || '').replace(/\n*Point details:\n(?:[•\-]\s.*(?:\n|$))*$/, '').trim();
}

// avoid lines parseOutline's slide-start regex would mistake for "N. <new slide>"
function safeNotesLine(line){
  return line.replace(/^(\d+)\s*([.):])\s*/, '$1 — ');
}

/* turn the current deck back into the plain-text outline format, for
   bulk-editing wording across many slides and rebuilding. Rebuilding from
   this text replaces the deck, so placed images and manual positions/sizes
   are not preserved — only headlines, points, callouts, figure/notes text,
   layout choices and deck-level title/presenter/date/design notes. */
function deckToOutline(deck){
  const out = [`# ${deck.title || 'Untitled deck'}`];
  if (deck.presenter) out.push(`Presenter: ${deck.presenter}`);
  if (deck.date) out.push(`Date: ${deck.date}`);
  if (deck.designNotes) out.push(`Design: ${deck.designNotes}`);
  if (deck.fillIn){
    out.push('Mode: fill-in', `Projector theme: ${deck.projectorTheme || 'light'}`);
    if (deck.presenterStyle === 'projector') out.push('Presenter style: match projector');
  }
  out.push('');

  deck.slides.forEach((s, i) => {
    out.push(`${i + 1}. TYPE: ${s.type}`);
    if (s.headline) out.push(`   HEADLINE: ${s.headline}`);
    if (s.say) out.push(`   SAY: ${s.say}`);
    if (s.roots) out.push(`   ROOTS: ${s.roots}`);
    const lay = LAYOUT_TO_OUTLINE[s.layout];
    if (lay) out.push(`   LAYOUT: ${lay}`);
    if (s.annotations && s.annotations.length){
      out.push('   POINTS:');
      s.annotations.forEach(a => out.push(`   - ${(a.full && a.full.trim()) || a.text}`
        + (a.subject && a.subject !== a.text ? ` | ${a.subject}` : '')));
    }
    if (s.callout) out.push(`   CALLOUT: ${s.callout}`);
    if (s.figure) out.push(`   FIGURE: ${s.figure}`);
    if (s.draw) out.push(`   DRAW: ${s.draw}`);
    const notes = stripPointDetails(s.notes);
    if (notes){
      const [first, ...rest] = notes.split('\n');
      out.push(`   NOTES: ${first}`);
      rest.forEach(line => out.push(`   ${safeNotesLine(line)}`));
    }
    out.push('');
  });

  return out.join('\n').trim() + '\n';
}

/* ================= outline-from-prose ================= */

/* single source of truth for the outline grammar: shown in the UI hint and
   sent to the AI engine, so the two never drift apart */
const OUTLINE_FORMAT_SPEC = `LectureFlow outline format:
# Deck title
Presenter: name (optional)
Design: free-text mood/colour notes (optional)

N. TYPE: title | roadmap | section | content | takeaway
   HEADLINE: the slide heading
   LAYOUT: (optional) annotated | scene | profile | figure right | figure left | spotlight | cards | cinematic | figure grid | board notes | statement | quote
   POINTS:
   - one idea per bullet (long ones are auto-compressed; detail moves to notes)
   - on a scene slide, one subject per bullet: "Label | what to picture", e.g. "Sea urchins | purple sea urchin"
   CALLOUT: a single highlighted stat or quote (optional)
   FIGURE: what the central image should show (optional but recommended on content slides)
   NOTES: speaker notes (optional)

Guidance: most content slides should be image-first — give them a vivid FIGURE
and 3–5 short POINTS (default annotated layout, so omit LAYOUT). Open with a
TYPE: title slide; add a TYPE: roadmap after it when there are 4+ themes; use
TYPE: section dividers between major parts; end with a TYPE: takeaway. Use only
these layouts:
- (no LAYOUT line) annotated: one big picture with 2-4 short labels around it.
- figure right / figure left: picture on one side, 2-4 points as plain lines on
  the other, bottom line across the full width.
- spotlight: one large picture with up to 3 big points beside it.
- cards: a picture with its points as numbered cards.
- cinematic: one full-bleed photo with the text over it (at most one per part).
- figure grid: 2-4 photos side by side, each captioned; POINTS as "Caption |
  exact thing to picture". Good for comparing two or three things you can see.
- board notes: text without a picture, each point a big full-width line. Use it
  for definitions ("Contaminant: above normal, may or may not harm"), contrasts
  between ideas, and labelled numbers ("Lead: 97% from people"). Optional FIGURE
  shows a picture on the right.
- statement: ONLY for 3 or more points shown as big numbered lines: objectives,
  main points, or the steps of a process in order.
- quote: one sentence shown large and centered, in CALLOUT; HEADLINE is the small
  line under it. Use it for a real quotation (HEADLINE = who said it) or for a
  question to the class (HEADLINE = "Ask the class" or a hint).
Never use LAYOUT: comparison, table, timeline, panels, band or gallery, and never
use statement with only 1-2 points. Contrasts between things you can see: a scene
or figure grid. Contrasts between ideas, and data rows: board notes. A sequence or
cycle: statement (numbered steps) or a series of slides. LAYOUT: scene when a slide shows 2-6 different organisms or
objects side by side (each is cut out and floated on the slide with its own
label; write each POINT as "Label | exact species or object to picture" and put
the slide's one-sentence bottom line in CALLOUT), LAYOUT: profile for one
taxonomic group or organism (FIGURE is the big main photo of a representative
species; 2-3 POINTS become oval insets, each "Label | what to picture", e.g.
"Intertidal zone | sea stars in a tide pool" or ">10,000 m | abyssal sea stars";
CALLOUT gives the species count and ecological role). Math: write equations as LaTeX, inline with $...$ or on
their own as $$...$$ (e.g. "Population growth follows $\\frac{dN}{dt} = rN(1-N/K)$"
or its own POINT "$$p^2 + 2pq + q^2 = 1$$") — these render as typeset notation,
so define each symbol in the surrounding POINTS or NOTES. Output ONLY the
outline, no commentary or code fences.`;

/* deterministic, no-network draft: turns raw prose into a LectureFlow outline
   string, biased toward image-first annotated content slides but mixing in
   roadmap/section/takeaway structure and comparison/timeline/quote/statement
   layouts where the prose suggests them */
function proseToOutline(text){
  text = (text || '').replace(/\r\n?/g, '\n').trim();
  if (!text) return '# Untitled deck\n\n1. TYPE: title\n   HEADLINE: Untitled deck\n';

  const splitSentences = t => (t || '')
    .replace(/\s+/g, ' ').trim()
    .split(/(?<=[.!?])\s+(?=[A-Z"“])/)
    .map(s => s.trim()).filter(Boolean);
  const titleCase = s => s.replace(/\b\w/g, c => c.toUpperCase());

  // ---- split into blocks: heading + following lines, or blank-line paragraphs
  const hasHeadings = /^#{1,6}\s+/m.test(text);
  let blocks = [];
  if (hasHeadings){
    let b = null;
    for (const line of text.split('\n')){
      const m = line.match(/^(#{1,6})\s+(.+)$/);
      if (m){
        if (b) blocks.push(b);
        b = { heading: m[2].trim(), level: m[1].length, lines: [] };
      } else if (b){
        b.lines.push(line);
      } else {
        b = { heading: null, level: 0, lines: [line] };
      }
    }
    if (b) blocks.push(b);
  } else {
    blocks = text.split(/\n\s*\n+/).map(t => t.trim()).filter(Boolean)
      .map(t => ({ heading: null, level: 0, lines: t.split('\n') }));
  }
  blocks = blocks.map(b => ({ ...b, text: b.lines.join(' ').replace(/\s+/g, ' ').trim() }))
    .filter(b => b.heading || b.text);

  // ---- title: first H1, else a short version of the opening sentence
  const h1 = blocks.find(b => b.heading && b.level === 1);
  let title;
  if (h1) title = h1.heading;
  else {
    const first = splitSentences(blocks[0] ? (blocks[0].heading || blocks[0].text) : '')[0];
    title = shortenPoint(first || 'Untitled deck');
  }
  const bodyBlocks = blocks.filter(b => b !== h1 || b.text);

  // ---- section dividers: the shallowest heading level, only if >1 level is used
  const levels = [...new Set(bodyBlocks.filter(b => b.heading).map(b => b.level))].sort((a, b) => a - b);
  const sectionLevel = levels.length > 1 ? levels[0] : null;

  const STAT       = /(\b\d[\d.,]*\s*%?)|\b(first|only|most|largest|smallest|fastest|oldest|never|always)\b|"[^"]{8,}"/i;
  const COMPARISON = /\bvs\.?\b|versus|compared with|on the other hand|whereas|unlike/i;
  const TIMELINE   = /\bfirst\b.*\bthen\b|\bfinally\b|\bstage\b|\bstep\b|\b1[89]\d\d\b|\b20\d\d\b/i;
  const TAKEAWAY   = /^(?:in (?:summary|conclusion)|overall|to sum up|key takeaway)/i;
  const QUOTE      = /^["“](.{8,})["”]\.?$/;

  // ---- one "unit" per block: a content/section slide's worth of material
  const units = [];
  for (const b of bodyBlocks){
    const sentences = splitSentences(b.text);
    const isSection = !!(b.heading && sectionLevel != null && b.level === sectionLevel);
    const headline = b.heading ? b.heading : titleCase(shortenPoint(sentences[0] || b.text || 'More'));
    const figure = keywordize(headline) || keywordize(title) || 'concept illustration';

    if (isSection){
      units.push({ type: 'section', headline, figure });
      continue;
    }

    const qm = sentences.length === 1 && sentences[0].match(QUOTE);
    if (qm){
      units.push({ type: 'content', headline: qm[1], points: [], callout: '', figure, layout: 'quote', takeaway: false });
      continue;
    }

    const isTakeaway = TAKEAWAY.test(b.text);
    let points = sentences.filter(s => s.split(/\s+/).length >= 3);

    let callout = '';
    let ci = points.findIndex(p => /\d/.test(p) && STAT.test(p));
    if (ci < 0) ci = points.findIndex(p => STAT.test(p));
    if (ci >= 0){ callout = points[ci]; points = points.filter((_, i) => i !== ci); }

    let layout = null;
    if (COMPARISON.test(b.text)) layout = 'notes';
    else if (TIMELINE.test(b.text) && points.length >= 3) layout = 'statement';
    else if (!b.heading && sentences.length === 1 && points.length <= 1) layout = 'statement';
    if (layout === 'statement') points = [];

    units.push({ type: isTakeaway ? 'takeaway' : 'content', headline, points, callout, figure, layout, takeaway: isTakeaway });
  }

  // ---- assemble slides: title, optional roadmap, then units (takeaways last,
  // long point lists split into "(cont.)" continuation slides)
  const takeawayUnits = units.filter(u => u.type === 'takeaway');
  const otherUnits = units.filter(u => u.type !== 'takeaway');

  const slides = [];
  for (const u of otherUnits){
    if (u.type === 'section'){ slides.push({ type: 'section', headline: u.headline, figure: u.figure }); continue; }
    if (!u.points.length){
      slides.push({ type: 'content', headline: u.headline, points: [], callout: u.callout, figure: u.figure, layout: u.layout });
      continue;
    }
    for (let i = 0; i < u.points.length; i += 5){
      slides.push({
        type: 'content',
        headline: i === 0 ? u.headline : u.headline + ' (cont.)',
        points: u.points.slice(i, i + 5),
        callout: i === 0 ? u.callout : '',
        figure: u.figure,
        layout: i === 0 ? u.layout : null,
      });
    }
  }
  for (const u of takeawayUnits){
    slides.push({ type: 'takeaway', headline: u.headline, points: u.points.slice(0, 4), callout: u.callout, figure: '' });
  }

  const contentHeadlines = slides.filter(s => s.type === 'content').map(s => s.headline);
  const out = [{ type: 'title', headline: title }];
  if (contentHeadlines.length >= 4){
    out.push({ type: 'roadmap', headline: "Today's journey", points: contentHeadlines.slice(0, 8) });
  }
  out.push(...slides);

  // ---- render
  const lines = [`# ${title}`, ''];
  out.forEach((sp, i) => {
    lines.push(`${i + 1}. TYPE: ${sp.type}`);
    if (sp.headline) lines.push(`   HEADLINE: ${sp.headline}`);
    if (sp.layout) lines.push(`   LAYOUT: ${sp.layout}`);
    if (sp.points && sp.points.length){
      lines.push('   POINTS:');
      for (const p of sp.points) lines.push(`   - ${p}`);
    }
    if (sp.callout) lines.push(`   CALLOUT: ${sp.callout}`);
    if (sp.figure) lines.push(`   FIGURE: ${sp.figure}`);
    lines.push('');
  });
  return lines.join('\n');
}

/* AI-assisted draft: same output shape as proseToOutline, via the Anthropic
   Messages API called directly from the browser */
async function proseToOutlineAI(text, { key, model } = {}){
  const res = await apiFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: model || aiModel(),
      max_tokens: 4000,
      system: OUTLINE_FORMAT_SPEC,
      messages: [{ role: 'user', content:
        'Turn the following source material into a LectureFlow outline following the format and guidance exactly. '
        + 'Favour image-first content slides with FIGURE lines; mix in section/roadmap/takeaway structure and '
        + 'comparison/timeline/quote/statement layouts where the content fits.\n\n--- SOURCE ---\n' + text }],
    }),
  });
  if (!res.ok) throw new Error('API ' + res.status + (res.status === 401 ? ' — check your key' : ''));
  const j = await res.json();
  const out = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  return out.replace(/^```[\w]*\n?|\n?```$/g, '');
}

/* ---------- reading PDF → outline ----------
   Pull the text out of a reading PDF (reusing the pdf.js already loaded for
   figure extraction) and convert it to a LectureFlow outline in one step. */
async function pdfPagesText(file){
  await ensurePdfJs();
  const buf = await file.arrayBuffer();
  const doc = await window.pdfjsLib.getDocument({ data: buf }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++){
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    pages.push(tc.items.map(it => it.str).join(' ').replace(/\s+/g, ' ').trim());
  }
  return pages;
}
async function pdfToText(file){
  return (await pdfPagesText(file)).filter(Boolean).join('\n\n');
}

/* Conversion rules distilled from docs/notebooklm-outline-conversion-plan.md,
   so a reading prompt PDF maps onto LectureFlow's own grammar and house style
   instead of carrying another tool's boilerplate across. */
const READING_TO_OUTLINE_SYS = OUTLINE_FORMAT_SPEC + `

You are converting a class reading into an outline for THIS teacher's ornithology course.

First decide which kind of source you were given:

(A) A slide-generator PROMPT document (it contains standing instructions for
another tool — exact colours/fonts, "max 5 bullets", "no AI images", photo
sourcing rules — followed by a slide-by-slide outline). DISCARD the standing
instructions entirely; LectureFlow has its own design system and its image panel
is already licensed-sources-only. Convert only the slide-by-slide content, using
this mapping:
- TITLE SLIDE -> TYPE: title. If it opens with a quotation, add LAYOUT: quote and put the quote in CALLOUT.
- ROADMAP / numbered agenda -> TYPE: roadmap. Drop any circled numbers (roadmap auto-numbers). No FIGURE or CALLOUT needed.
- SECTION HEADER -> TYPE: section. Keep it minimal: HEADLINE + FIGURE + one CALLOUT tagline; move any bullets into NOTES.
- Ordinary content slide -> TYPE: content, no LAYOUT (the annotated-figure default). If its photo line describes a collage/mosaic or names several species, use LAYOUT: figure grid and make each POINT name its own species so every panel has a subject.
- CHALLENGE QUESTION -> TYPE: content with LAYOUT: board notes. HEADLINE is a short framing title beginning "Challenge — ". The question itself goes in CALLOUT, the given facts become POINTS, and any "what to listen for" guidance goes in NOTES.
- Closing COMPETENCY QUIZ / BIG PICTURE -> TYPE: takeaway. Write 4-5 POINTS that recap the underlying concepts (one per quiz question). Put the closing takeaway line in CALLOUT. Move the full multiple-choice questions, with the correct answer marked, into NOTES as a teacher-facing quiz bank (NOTES is never shown to the audience).

(B) Raw lecture notes or prose with no slide structure. Then build the deck
yourself: open with TYPE: title, add TYPE: roadmap when there are 3+ themes, one
TYPE: section per major part, and close with TYPE: takeaway. Split every heading
across AT LEAST TWO content slides grouped by sub-idea, each with its own fresh
headline, 2-4 short POINTS, and its own FIGURE.

Field rules for both cases:
- PHOTO:/image lines -> FIGURE:. Strip all sourcing boilerplate and keep only the subject, rewritten as a vivid, search-friendly phrase. Always name the exact species when the source names one — the image search keys off this text.
- TAKEAWAY: -> CALLOUT:. Every content slide should get one.
- Keep the source's own wording, facts and order. Do not invent facts.
- POINTS are short phrases (roughly 8-14 words). Longer detail belongs in NOTES.
- Replace robotic arrows and ALL-CAPS with plain phrasing; drop bullets that merely restate the CALLOUT.
- Design: pick ONE mood word from ocean, forest, ember, plum or slate if the source suggests it; otherwise omit the line.
- CRITICAL PARSER RULE: never begin any line inside NOTES with a number followed by "." ")" or ":" — that starts a new slide. Write quiz items as "Question 1 — ..." instead.

Output ONLY the outline. No commentary, no code fences.`;

async function pdfToOutline(file){
  const btn = $('#btn-outline-pdf');
  if (!settings.anthropicKey){ toast('Add your Anthropic API key in Settings (⚙) to convert a reading PDF'); return; }
  if (btn) btn.disabled = true;
  try {
    toast('Reading the PDF…', 30000);
    const text = await pdfToText(file);
    if (!text || text.length < 40){
      toast('No text found in that PDF — it may be scanned images rather than text');
      return;
    }
    // guard against a runaway request on an unexpectedly huge document
    const src = text.length > 120000 ? text.slice(0, 120000) : text;
    toast('Converting to an outline — this can take up to a minute…', 90000);
    let sys = READING_TO_OUTLINE_SYS;
    const taste = loadTaste();
    if (taste && taste.profile)
      sys += "\n\nMatch this teacher's established style:\n" + taste.profile;
    const raw = await anthropicMessage({ system: sys, user:
      `Convert this reading into a LectureFlow outline.\n\n--- SOURCE (${file.name}) ---\n` + src,
      maxTokens: 8000 });
    const outline = raw.replace(/^```[\w]*\n?|\n?```$/g, '').trim();
    if (!outline){ toast('The conversion came back empty — try again'); return; }
    $('#outline-text').value = outline;
    const n = (outline.match(/^\s*\d+\.\s*TYPE:/gim) || []).length;
    toast(`Drafted ${n || 'an'} slide${n === 1 ? '' : 's'} from ${file.name} — review it, then Build deck →`, 8000);
  } catch (e){
    toast('Could not convert that PDF — ' + (e.message || 'try again'));
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ---------- import an existing slide deck (PDF) → restyled outline ----------
   Converts someone else's lecture deck (with a real text layer) into a
   LectureFlow outline in this teacher's image-first style, preserving the
   content and order but splitting any overloaded slide across several. */
const IMPORT_DECK_SYS = OUTLINE_FORMAT_SPEC + `

You are converting an EXISTING lecture slide deck into an outline for THIS teacher's course, in their image-first LectureFlow style. You receive the deck's extracted text, one block per source slide, delimited by "=== SLIDE n ===".

Rules:
- Preserve the deck's content, wording, facts and order. Do not invent material or add topics that aren't there.
- Each source slide becomes ONE OR MORE LectureFlow slides. This is the most important rule: if a source slide carries more than about 4 distinct ideas/points (a dense bulleted slide), SPLIT it into multiple content slides grouped by sub-idea, each with its own specific HEADLINE and 2-4 short POINTS. A slide that is already focused stays as one.
- Turn full sentences into short POINTS (roughly 8-14 words); push extra detail into NOTES.
- Give the deck a clear spine: open with TYPE: title, add TYPE: roadmap when there are 3+ major parts, a TYPE: section divider before each major part, and close with TYPE: takeaway. Infer these from the source's own structure (its title slide, section headers, summary slide).
- Every content slide gets a FIGURE: a vivid, specific, search-friendly description of the image it should show — name the exact species/subject when the slide names one. This seeds the image search.
- Use LAYOUT only for clear cases: board notes for definitions, contrasts and labelled numbers without a picture; statement for 3+ numbered steps or main points; quote for a quotation or a question to the class. Never use comparison, table, timeline, panels, band or gallery.
- Move speaker-facing detail, citations and any answer keys into NOTES (never shown to the audience). Never begin a NOTES line with a number followed by "." ")" or ":".
- Drop slide furniture that doesn't belong (page numbers, the other deck's footer/branding, "Any questions?" slides).

Output ONLY the outline. No commentary, no code fences.`;

async function importPresentationPdf(file){
  const btn = $('#btn-outline-import');
  if (!settings.anthropicKey){ toast('Add your Anthropic API key in Settings (⚙) to import a presentation'); return; }
  if (btn) btn.disabled = true;
  try {
    toast('Reading the presentation…', 30000);
    const pages = (await pdfPagesText(file)).map(t => t.trim());
    const nonEmpty = pages.filter(Boolean).length;
    if (nonEmpty < 1 || pages.join('').length < 40){
      toast('No selectable text found — this PDF looks like scanned images, which can\'t be imported yet');
      return;
    }
    let src = pages.map((t, i) => `=== SLIDE ${i + 1} ===\n${t || '(no text on this slide)'}`).join('\n\n');
    if (src.length > 120000) src = src.slice(0, 120000);
    toast(`Restyling ${nonEmpty} slides into your outline — this can take a minute…`, 120000);
    let sys = IMPORT_DECK_SYS;
    const taste = loadTaste();
    if (taste && taste.profile) sys += "\n\nMatch this teacher's established style:\n" + taste.profile;
    const raw = await anthropicMessage({ system: sys, user:
      `Convert this ${nonEmpty}-slide presentation into a LectureFlow outline in the teacher's style, splitting any overloaded slide.\n\n--- SOURCE (${file.name}) ---\n` + src,
      maxTokens: 8000 });
    const outline = raw.replace(/^```[\w]*\n?|\n?```$/g, '').trim();
    if (!outline){ toast('The import came back empty — try again'); return; }
    $('#outline-text').value = outline;
    const n = (outline.match(/^\s*\d+\.\s*TYPE:/gim) || []).length;
    const grew = n > nonEmpty ? ` (${nonEmpty} source slides → ${n}, dense ones split)` : '';
    toast(`Imported ${n || 'the'} slides from ${file.name}${grew} — review, then Build deck →`, 9000);
  } catch (e){
    toast('Could not import that presentation — ' + (e.message || 'try again'));
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ---------- import a PowerPoint (.pptx) → a built deck, images preserved ----------
   Unlike the PDF importer (which extracts text only and drafts an editable
   outline), this reads the .pptx ZIP directly, carries every image across, keeps
   the full source text in speaker notes, condenses each slide's text into short
   house-style labels, and detects a one-line takeaway per slide. The result is a
   finished LectureFlow deck in the image-dominant "annotated" style, not an
   outline — so nothing (content or images) is lost in a round-trip through text. */

const OOXML_R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
function ooxmlRelAttr(el, name){
  return el.getAttributeNS(OOXML_R_NS, name) || el.getAttribute('r:' + name) || '';
}
async function ensureJSZip(){
  if (!window.JSZip) await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
  return window.JSZip;
}
// resolve a rels Target (e.g. "../media/image1.png") against a slide path into a zip key
function resolveZipTarget(target, fromDir){
  if (!target) return '';
  if (target.startsWith('/')) return target.replace(/^\/+/, '');
  const parts = (fromDir + '/' + target).split('/');
  const out = [];
  for (const p of parts){
    if (p === '' || p === '.') continue;
    if (p === '..') out.pop(); else out.push(p);
  }
  return out.join('/');
}

/* Pull the slide order, per-slide text (title vs. body) and images out of a
   .pptx. Returns { title, slides:[{ headline, paras:[str], images:[dataURL] }] }.
   Images are decoded to data URLs but NOT yet shrunk (that happens at build). */
async function pptxExtract(file){
  const JSZip = await ensureJSZip();
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const parser = new DOMParser();
  const parse = async name => {
    const f = zip.file(name); if (!f) return null;
    return parser.parseFromString(await f.async('string'), 'application/xml');
  };

  // 1) slide order: presentation.xml <p:sldId r:id> → presentation rels Target
  let order = [];
  const presRels = await parse('ppt/_rels/presentation.xml.rels');
  const pres = await parse('ppt/presentation.xml');
  if (pres && presRels){
    const relMap = {};
    for (const rel of presRels.getElementsByTagName('Relationship'))
      relMap[rel.getAttribute('Id')] = rel.getAttribute('Target');
    for (const s of pres.getElementsByTagName('p:sldId')){
      const tgt = relMap[ooxmlRelAttr(s, 'id')];
      if (tgt) order.push(resolveZipTarget(tgt, 'ppt'));
    }
  }
  // fallback: every slide file, numeric-sorted
  if (!order.length){
    order = Object.keys(zip.files)
      .filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => (+a.match(/(\d+)/)[1]) - (+b.match(/(\d+)/)[1]));
  }

  const slides = [];
  for (const path of order){
    const xml = await parse(path); if (!xml) continue;
    const dir = path.replace(/\/[^/]+$/, '');

    // text, grouped by shape; the title placeholder becomes the headline
    let headline = '';
    const paras = [];
    for (const sp of xml.getElementsByTagName('p:sp')){
      const ph = sp.getElementsByTagName('p:ph')[0];
      const isTitle = ph && /title/i.test(ph.getAttribute('type') || '');
      const shapeParas = [];
      for (const p of sp.getElementsByTagName('a:p')){
        const txt = Array.from(p.getElementsByTagName('a:t')).map(t => t.textContent).join('').trim();
        if (txt) shapeParas.push(txt);
      }
      if (!shapeParas.length) continue;
      if (isTitle && !headline) headline = shapeParas.join(' ');
      else paras.push(...shapeParas);
    }
    // table text (a:tbl lives in p:graphicFrame, not p:sp) so nothing is dropped
    for (const tbl of xml.getElementsByTagName('a:tbl')){
      for (const row of tbl.getElementsByTagName('a:tr')){
        const cells = Array.from(row.getElementsByTagName('a:tc')).map(tc =>
          Array.from(tc.getElementsByTagName('a:t')).map(t => t.textContent).join('').trim()).filter(Boolean);
        if (cells.length) paras.push(cells.join(' — '));
      }
    }
    if (!headline && paras.length) headline = paras.shift();

    // images: a:blip r:embed → slide rels Target → ppt/media/*
    const rels = await parse(dir.replace(/slides$/, 'slides/_rels') + path.replace(/^.*\//, '/') + '.rels');
    const relMap = {};
    let notesTarget = '';
    if (rels) for (const rel of rels.getElementsByTagName('Relationship')){
      relMap[rel.getAttribute('Id')] = rel.getAttribute('Target');
      if (/\/notesSlide$/.test(rel.getAttribute('Type') || '')) notesTarget = rel.getAttribute('Target');
    }

    // source speaker notes (preserved verbatim), minus the slide-number placeholder
    let notes = '';
    if (notesTarget){
      const nx = await parse(resolveZipTarget(notesTarget, dir));
      if (nx){
        const chunks = [];
        for (const sp of nx.getElementsByTagName('p:sp')){
          const ph = sp.getElementsByTagName('p:ph')[0];
          if (ph && /sldNum|dt/i.test(ph.getAttribute('type') || '')) continue;   // skip number/date furniture
          const t = Array.from(sp.getElementsByTagName('a:t')).map(x => x.textContent).join('').trim();
          if (t) chunks.push(t);
        }
        notes = chunks.join('\n').trim();
      }
    }
    const images = [];
    const seen = new Set();
    for (const blip of xml.getElementsByTagName('a:blip')){
      const rid = ooxmlRelAttr(blip, 'embed') || ooxmlRelAttr(blip, 'link');
      if (!rid || seen.has(rid)) continue;
      seen.add(rid);
      const key = resolveZipTarget(relMap[rid], dir);
      const mediaFile = key && zip.file(key);
      if (!mediaFile) continue;
      const ext = (key.match(/\.(\w+)$/) || [, 'png'])[1].toLowerCase();
      if (['emf', 'wmf', 'svg', 'svgz'].includes(ext)) continue;   // vector formats <img> can't show
      const b64 = await mediaFile.async('base64');
      images.push('data:image/' + (ext === 'jpg' ? 'jpeg' : ext) + ';base64,' + b64);
    }
    slides.push({ headline, paras, images, notes });
  }
  return { title: file.name.replace(/\.pptx$/i, '').replace(/[_-]+/g, ' ').trim(), slides };
}

/* Ask Claude, in one batched call, for a takeaway + short labels per slide.
   Content-preserving: labels/takeaways are drawn only from the slide's own text,
   no new facts. Returns a map i → { takeaway, points:[str] }. Best-effort — on
   any failure the caller falls back to a purely local condense. */
const PPTX_TAKEAWAY_SYS =
`You are helping a teacher restyle an inherited slide deck into an image-first format. For EACH source slide you are given its heading and its body text (bullets/paragraphs).

For each slide return:
- "takeaway": ONE short sentence (max ~14 words) stating the slide's single key point. Draw it ONLY from that slide's own content — never invent a fact, number, name or claim. If the slide is a pure title/section divider or has no substantive point, use "".
- "points": 3-5 SHORT labels (each ~4-12 words) that condense the body text into museum-label phrases. Preserve exact species, names, numbers and terms. Keep the source's meaning and order. Do NOT add points that aren't supported by the text. If the slide has little text, return fewer (or []).

Rules:
- Preserve wording where you can; you are shortening, not rewriting.
- No em dashes; use commas.
- Never restate the takeaway as one of the points.

Respond with ONLY a JSON array, one object per slide in order:
[{"i":0,"takeaway":"...","points":["...","..."]}, ...]
No prose, no code fences.`;

async function pptxDetectTakeaways(slides){
  if (!settings.anthropicKey) return null;
  const payload = slides.map((s, i) => ({
    i,
    heading: s.headline || '',
    body: s.paras.join('\n').slice(0, 1600)   // cap each slide so a giant deck stays in budget
  }));
  try {
    const raw = await anthropicMessage({
      system: PPTX_TAKEAWAY_SYS,
      user: 'Slides:\n' + JSON.stringify(payload),
      maxTokens: 7000
    });
    const json = raw.replace(/^```[\w]*\n?|\n?```$/g, '').trim();
    const arr = JSON.parse(json);
    const map = {};
    for (const o of arr) if (o && typeof o.i === 'number') map[o.i] = o;
    return map;
  } catch (e){ return null; }
}

/* Full speaker-notes text for an imported slide: the slide's own body text
   (so the verbatim content survives even though the slide shows short labels),
   followed by the source deck's original speaker notes when it had any. */
function pptxSlideNotes(s){
  const body = [s.headline, ...s.paras].filter(Boolean).join('\n');
  if (s.notes) return (body ? body + '\n\n' : '') + '— Original speaker notes —\n' + s.notes;
  return body;
}

async function importPptx(file){
  const btns = [$('#btn-outline-pptx'), $('#btn-home-pptx')].filter(Boolean);
  btns.forEach(b => b.disabled = true);
  try {
    toast('Reading the PowerPoint…', 30000);
    let extracted;
    try { extracted = await pptxExtract(file); }
    catch (e){ toast('Could not read that .pptx — ' + (e.message || 'is it a valid PowerPoint file?')); return; }
    const src = extracted.slides;
    if (!src.length){ toast('No slides found in that file'); return; }
    const imgCount = src.reduce((n, s) => n + s.images.length, 0);

    // AI takeaway + label pass (optional; deck still imports without a key)
    toast(`Detecting takeaways across ${src.length} slides…`, 90000);
    const ai = await pptxDetectTakeaways(src);

    // carry a source slide's images across: shrink for storage, place by the house layout
    const attachImages = async (slide, dataUrls) => {
      for (const dataUrl of dataUrls){
        let srcUrl = dataUrl, dim;
        try { srcUrl = await shrinkImage(dataUrl); } catch (e){}
        try { dim = await loadImageDim(srcUrl); } catch (e){ continue; }   // skip an unreadable image
        const im = { id: uid(), src: srcUrl, x: 0, y: 0, w: 0, h: 0, cutout: false, cutSrc: null, attr: {} };
        im.altFor = imgFingerprint(im);
        Object.assign(im, defaultImagePlacement(slide, dim.w, dim.h));
        slide.images.push(im);
      }
    };

    const deck = newDeck();
    // If the source's own first slide reads like a title (a heading, at most one
    // line of body), use it as the deck's title slide instead of a filename one.
    const first = src[0];
    const firstIsTitle = !!(first && first.headline && first.paras.length <= 1 && !first.images.length);
    deck.title = (firstIsTitle ? first.headline : extracted.title) || 'Imported deck';
    const titleSlide = blankSlide('title');
    titleSlide.headline = deck.title;
    if (firstIsTitle){
      if (first.paras.length) titleSlide.callout = first.paras[0];
      titleSlide.notes = pptxSlideNotes(first);
    }
    deck.slides.push(titleSlide);

    toast(`Placing ${imgCount} image${imgCount === 1 ? '' : 's'}…`, 90000);
    for (let i = firstIsTitle ? 1 : 0; i < src.length; i++){
      const s = src[i];
      const a = ai && ai[i];
      const slide = blankSlide('content');
      slide.headline = s.headline || (a && a.points && a.points.length ? '' : 'Slide ' + (i + 1));
      // labels: AI-condensed when available, else a local condense of each paragraph
      const points = (a && Array.isArray(a.points) && a.points.length)
        ? a.points
        : s.paras.slice(0, 6);
      slide.annotations = points.slice(0, 6).map(pt => ({
        id: uid(), text: shortenPoint(pt), full: pt, orig: pt, x: null, y: null
      }));
      // takeaway → the wide bottom banner (callout)
      if (a && a.takeaway) slide.callout = a.takeaway;
      // preserve the FULL original text verbatim in speaker notes — nothing lost
      slide.notes = pptxSlideNotes(s);
      await attachImages(slide, s.images);
      // a figure hint for slides that arrived with no image, so Fill-figures works
      if (!slide.images.length) slide.figure = s.headline || (points[0] || '');
      deck.slides.push(slide);
    }
    openDeck(deck);
    const note = ai ? '' : ' (add your Anthropic key in Settings for auto takeaways)';
    toast(`Imported ${src.length} slides with ${imgCount} image${imgCount === 1 ? '' : 's'} — pick a theme up top to restyle${note}`, 10000);
  } catch (e){
    toast('Could not import that PowerPoint — ' + (e.message || 'try again'));
  } finally {
    btns.forEach(b => b.disabled = false);
  }
}

/* ================= plan a lecture (deck skeleton) =================
   Writes a whole lecture outline in the shape of the teacher's best deck:
   title → (About me) → hook → reveal → objectives → roadmap → topics (each with
   series slides, a class question/demo, analogies) → quiz → wrap-up, where the
   N objectives map one-to-one onto N roadmap topics, N quiz questions and N
   wrap-up points. Builds it, adds roadmap recaps, and can auto-fill images. */
const ABOUTME_KEY = 'lectureflow.aboutMe';

const PLAN_SYS = OUTLINE_FORMAT_SPEC + `

You plan a complete university lecture as a LectureFlow outline, modelled on this teacher's best deck (an Echinodermata lecture). What makes that deck work, and what you must reproduce:
- Organisms and objects float on the slide as cut-outs with short labels beside them (LAYOUT: scene), rather than bullet lists.
- Every content slide ends on one big sentence at the bottom (CALLOUT): usually the takeaway, sometimes a cliffhanger into the next slide.
- One concept is unrolled across several consecutive slides that share the same HEADLINE (series slides), each adding one idea.
- The lecture is backward-designed: N objectives = N roadmap topics = N quiz questions = N wrap-up points, in the same order.
- Language support: Greek/Latin roots of key terms (ROOTS:) and pronunciation guides for hard names (SAY:).
- It stays conversational: questions to the class, live demos, everyday analogies and pop-culture links.

WRITE THESE SLIDES, IN THIS ORDER:
1. TYPE: title. HEADLINE: the topic's formal name. CALLOUT: a subtitle naming the lecture's angle (e.g. "Natural History, Physiology, & Ecology").
2. (Never write an "about me" or introduction-of-the-teacher slide; it is inserted automatically.)
3. HOOK (only if requested): TYPE: content, LAYOUT: scene. HEADLINE: a teaser like "Imagine an animal with …" adapted to the topic, without naming it. 3 POINTS, each a surprising trait as "Label | exact thing to picture" (e.g. "Eyes like this! | sea star eyespot close-up"). CALLOUT: a teasing line such as "…it might sound monstrous!".
4. REVEAL (only if the hook is requested): TYPE: content, LAYOUT: scene. HEADLINE naming the group ("These are traits of the echinoderms!"). SAY: pronunciation of the formal name. ROOTS: its Greek/Latin roots. 3-5 POINTS = representative members as "Common name | exact species". CALLOUT: formal name plus an anchor fact (e.g. species count).
5. TYPE: content, LAYOUT: statement. HEADLINE: "Lecture Objectives". POINTS: the objectives, each starting "#1.", "#2." … with a measurable verb. NOTES: the course objectives, if given.
6. TYPE: roadmap. HEADLINE: "Roadmap". POINTS: one short topic name per objective, in order, then a final point "Quick Quiz".
7. For EACH topic, in the same order as the objectives:
   a. TYPE: section. HEADLINE: "Topic N: <topic name>". FIGURE: one iconic subject for the topic.
   b. 5-9 TYPE: content slides that teach it, mixing:
      - LAYOUT: scene when showing 2-6 different organisms or objects side by side (POINTS as "Label | exact subject").
      - the default annotated layout (no LAYOUT line) for one subject with 2-4 short labels; FIGURE names the exact subject.
      - a SERIES where one concept needs unpacking: the SAME HEADLINE on 2-5 consecutive slides, each adding one idea (e.g. "The Water-Vascular System": water enters, canals, tube feet, predation, limits).
      - for a named taxonomic group: LAYOUT: profile. HEADLINE "<Formal name> (<common name>)", SAY: its pronunciation, FIGURE: a representative species (the big main photo), 2-3 POINTS as oval insets "Label | what to picture" (habitat, size extremes, depth range, a close-up of a key feature), CALLOUT: species count and ecological role.
      - ACTIVE BEAT (if requested), at least one per topic: TYPE: content, LAYOUT: quote. CALLOUT: the question to the class ("Why are there no freshwater echinoderms?") or the live demo ("Let's demo Pascal's law!"). HEADLINE: a one-line prompt or hint ("Think about what salt water does for them"). No POINTS. NOTES: what to listen for, or how to run the demo.
      - TEXT WITHOUT A PICTURE (definitions, a contrast between two ideas, a few labelled numbers): LAYOUT: board notes, 2-4 POINTS written as "Term: short definition" or "Label: number". For a process in order, LAYOUT: statement with 3-6 POINTS, one step each, in order.
      - TWO OR THREE THINGS SIDE BY SIDE that can be pictured: LAYOUT: scene (cut-outs) or LAYOUT: figure grid (photos with captions), POINTS as "Label | exact thing to picture".
      - LAYOUTS: use only annotated (no LAYOUT line), scene, profile, figure right, figure left, spotlight, cards, cinematic (at most one per part), figure grid, board notes, statement (3+ points only) and quote. Never comparison, table, timeline, panels, band or gallery.
      - ANALOGY (if requested) where it truly helps: an everyday object or pop-culture link as a scene subject (e.g. "Jaws of Life | hydraulic rescue tool").
8. TYPE: takeaway. HEADLINE: "Competency Quiz". POINTS: one short question per objective, in order. NOTES: a model answer for each, written as "Question 1 — answer" (never start a notes line with a number and a period).
9. TYPE: takeaway. HEADLINE: "Big Picture Wrap Up". POINTS: one sentence per objective, in order. CALLOUT: "Questions?".

STYLE RULES:
- CALLOUT on every content slide: one line, at most 12 words. About one in four is a cliffhanger into the next slide that starts or ends with "…" (e.g. "…luckily, there is a clue in their development!", "Despite this …"); never two cliffhangers in a row.
- POINTS are short (3-10 words), concrete labels, not sentences (except questions). Use exact species names; add the scientific name in parentheses where it helps.
- FIGURE lines name the exact organism, object or process, search-friendly. If a TEXTBOOK FIGURES list is given, reuse a matching caption's key words in FIGURE so that figure is found.
- ROOTS on slides that introduce a technical term with Greek or Latin roots: "word (transliteration) 'meaning'; word (transliteration) 'meaning'". SAY for hard formal names, in hyphenated syllables with the stressed one in capitals, e.g. "as-ter-OY-dee-uh".
- Only state facts you are confident are correct for a university course, and spell taxon names correctly. No em dashes.
- Output ONLY the outline. No commentary, no code fences.`;

async function loadAboutMe(){
  try { const raw = await IDB.get(ABOUTME_KEY); return raw ? JSON.parse(raw) : null; } catch (e){ return null; }
}
async function saveAboutMe(){
  const s = cur();
  if (!s){ toast('Open a deck first'); return; }
  await IDB.set(ABOUTME_KEY, JSON.stringify(s));
  toast('Saved as your About-me slide. The lecture planner will add it after the title of each new lecture', 6000);
}
function cloneSlideFresh(s){
  const c = JSON.parse(JSON.stringify(s));
  c.id = uid();
  const imgMap = {};
  (c.images || []).forEach(im => { const n = uid(); imgMap[im.id] = n; im.id = n; });
  (c.annotations || []).forEach(a => { a.id = uid(); if (a.img && imgMap[a.img]) a.img = imgMap[a.img]; });
  (c.texts || []).forEach(t => t.id = uid());
  (c.arrows || []).forEach(a => a.id = uid());
  delete c.recap; delete c.recapFor;
  return c;
}

/* series slides: a new slide right after this one with the same headline, roots
   and images, ready for the next idea */
function continueSlide(){
  const s = cur();
  if (!s) return;
  checkpoint();
  const n = cloneSlideFresh(s);
  n.annotations = []; n.callout = ''; n.notes = ''; n.texts = []; n.arrows = [];
  const keep = {};
  for (const k of ['headline', 'roots', 'say']) if (s.boxes && s.boxes[k]) keep[k] = { ...s.boxes[k] };
  n.boxes = keep;
  n.series = true;
  delete n.searchTerms;
  state.deck.slides.splice(state.cur + 1, 0, n);
  state.cur++;
  renderRail();
  selectSlide(state.cur);
  save();
  toast('Continued: same headline and images. Add the next idea and its bottom line');
}

/* ---------- grounding: plan from a textbook chapter or a reading ---------- */
const GROUND_SYS = `

GROUNDING — a SOURCE TEXT is provided (a textbook chapter or a reading), with pages marked [p. N]:
- Build the lecture from the SOURCE. Every fact, number, name, species, date and mechanism on a slide must come from it. Do not add outside facts; if something seems important but is not in the source, leave it out.
- Follow the source's own structure and emphasis when choosing topics, and keep its terminology and species names.
- End the NOTES of every content, section, quiz and wrap-up slide with a line "Source: p. N" or "Source: pp. N–M" giving the page(s) that support that slide.
- Hooks, class questions, demos and analogies may be your own framing, but any fact inside them must still come from the source.
- Prefer the source's figures: when the TEXTBOOK FIGURES list has a figure on the right page, reuse its caption's key words in FIGURE.`;

const VERIFY_SYS = `You fact-check a university lecture deck against its SOURCE TEXT (a textbook chapter or reading). Pages are marked [p. N].

For EACH slide listed, compare every factual claim (numbers, names, species, dates, mechanisms, definitions) with the SOURCE:
- "ok": every claim is stated in, or directly follows from, the source.
- "partly": some claims are supported, but at least one is not in the source or goes beyond it.
- "unsupported": the main claims are not in the source.
- "wrong": something contradicts the source.
Ignore pure framing: questions to the class, "Let's demo…", transitions, and cliffhangers or analogies that carry no factual claim.
For each slide that is not "ok", list each problem briefly, and if the source says something different, say what and on which page.

Reply with ONLY a JSON array, one entry per slide listed:
[{"i": <index>, "status": "ok" | "partly" | "unsupported" | "wrong", "pages": "p. N" or "pp. N-M", "issues": ["…"]}]`;

const SOURCE_CAP = 180000;   // characters of source text sent (a long chapter fits; a whole book doesn't)

/* the selected pages of a library book as one text with [p. N] markers (printed page numbers) */
async function sourceText(book, fromPrinted, toPrinted){
  await loadBooks();
  const meta = bookMeta.find(b => b.book === book);
  const texts = await bookText(book);
  if (!meta || !texts) return null;
  const a = clamp(pdfPageOf(meta, fromPrinted), 1, texts.length), z = clamp(pdfPageOf(meta, toPrinted), a, texts.length);
  const parts = [];
  for (let p = a; p <= z; p++) if ((texts[p - 1] || '').trim()) parts.push(`[p. ${printedPage(meta, p)}]\n${texts[p - 1]}`);
  let text = parts.join('\n\n');
  const trimmed = text.length > SOURCE_CAP;
  if (trimmed) text = text.slice(0, SOURCE_CAP);
  return { text, trimmed, pages: z - a + 1, meta, pdfFrom: a, pdfTo: z };
}

/* planner's book / chapter / page pickers */
async function fillPlanBooks(selectBook){
  await loadBooks();
  const sel = $('#plan-book');
  const keep = selectBook != null ? selectBook : sel.value;
  sel.innerHTML = '';
  sel.appendChild(new Option('General knowledge (no source)', ''));
  for (const m of bookMeta){
    const o = new Option(m.hasText ? m.book : `${m.book} (add it again to read its text)`, m.book);
    o.disabled = !m.hasText;
    sel.appendChild(o);
  }
  sel.appendChild(new Option('📄 Upload a reading or paper (PDF)…', '__upload'));
  sel.value = [...sel.options].some(o => o.value === keep && !o.disabled) ? keep : '';
  await onPlanBookChange();
}
async function onPlanBookChange(){
  const book = $('#plan-book').value;
  if (book === '__upload'){ $('#plan-book').value = ''; $('#file-plan-pdf').click(); return onPlanBookChange(); }
  const ch = $('#plan-chapter'), from = $('#plan-from'), to = $('#plan-to');
  ch.innerHTML = '';
  const on = !!book;
  ch.disabled = from.disabled = to.disabled = !on;
  $('#plan-verify-row').hidden = !on;
  if (!on){ from.value = to.value = ''; updatePlanGroundNote(); return; }
  const meta = bookMeta.find(b => b.book === book);
  const first = printedPage(meta, 1), last = printedPage(meta, meta.pages);
  ch.appendChild(new Option(`Whole text (pp. ${first}–${last})`, 'all'));
  (meta.chapters || []).forEach((c, i) =>
    ch.appendChild(new Option(`${c.title} (pp. ${printedPage(meta, c.start)}–${printedPage(meta, c.end)})`, String(i))));
  ch.value = (meta.chapters || []).length ? '0' : 'all';
  onPlanChapterChange();
}
function onPlanChapterChange(){
  const book = $('#plan-book').value;
  const meta = (bookMeta || []).find(b => b.book === book);
  if (!meta) return;
  const v = $('#plan-chapter').value;
  const c = v === 'all' ? { start: 1, end: meta.pages } : meta.chapters[+v];
  $('#plan-from').value = printedPage(meta, c.start);
  $('#plan-to').value = printedPage(meta, c.end);
  updatePlanGroundNote();
}
function updatePlanGroundNote(){
  const note = $('#plan-ground-note');
  const book = $('#plan-book').value;
  if (!book){
    note.textContent = 'Pick a textbook chapter or a reading and the lecture is built only from that text, with page citations in each slide\'s notes. Add textbooks with 📚 Textbook figures, or upload a paper here.';
    return;
  }
  const n = Math.max(0, (+$('#plan-to').value || 0) - (+$('#plan-from').value || 0) + 1);
  note.textContent = `The lecture will be built only from pp. ${$('#plan-from').value}–${$('#plan-to').value} (${n} page${n === 1 ? '' : 's'}), `
    + 'citing pages in each slide\'s notes.' + (n > 60 ? ' That\'s a lot of text: a single chapter plans better.' : '');
}
async function planUploadPdf(file){
  if (!file) return;
  if (figLibBuilding){ planStatus('Already reading a PDF — wait for it to finish', true); return; }
  $('#plan-go').disabled = true;
  try {
    const r = await addTextbookToLibrary(file, m => planStatus('Reading the PDF: ' + m));
    if (!r || !r.textPages){ planStatus('No selectable text found in that PDF (it may be a scan)', true); return; }
    planStatus(`Read ${r.textPages} pages of “${r.book}”${r.added ? ` and ${r.added} figures` : ''}. It's in your library now.`);
    await fillPlanBooks(r.book);
    updateFigLibBadge();
  } catch (e){
    planStatus('Could not read that PDF (' + (e.message || 'error') + ')', true);
  } finally { $('#plan-go').disabled = false; }
}

/* ---------- fact-check a deck against the text it was planned from ---------- */
function groundFp(s){
  return quickHash([s.headline, s.callout, ...(s.annotations || []).map(a => a.full || a.text)].join('|'));
}
async function verifyAgainstSource(deck, { onStatus } = {}){
  if (!deck || !deck.source){ toast('This deck wasn\'t planned from a text, so there is nothing to check it against'); return null; }
  if (!settings.anthropicKey){ toast('Add your Anthropic API key in Settings (⚙) to check facts'); return null; }
  const src = await sourceText(deck.source.book, deck.source.from, deck.source.to);
  if (!src){ toast(`“${deck.source.book}” is no longer in your library — add it again to check against it`); return null; }
  const list = deck.slides.map((s, i) => ({ i, type: s.type, headline: s.headline || '',
      points: (s.annotations || []).map(a => a.full || a.text).filter(Boolean), bottom: s.callout || '' }))
    .filter(x => ['content', 'section', 'takeaway'].includes(x.type) && !deck.slides[x.i].recap && (x.points.length || x.bottom || x.headline));
  onStatus && onStatus(`Checking ${list.length} slides against the text…`);
  const raw = await anthropicMessage({ system: VERIFY_SYS, maxTokens: 8000,
    user: `SOURCE TEXT (${deck.source.book}, pp. ${deck.source.from}–${deck.source.to}):\n${src.text}\n\nSLIDES:\n${JSON.stringify(list)}` });
  const arr = JSON.parse((raw.match(/\[[\s\S]*\]/) || [raw])[0]);
  const asked = new Set(list.map(x => x.i));
  let ok = 0, flagged = 0;
  for (const r of arr){
    const s = deck.slides[r.i];
    if (!s || !asked.has(r.i)) continue;
    const status = ['ok', 'partly', 'unsupported', 'wrong'].includes(r.status) ? r.status : 'partly';
    s.ground = { status, pages: r.pages || '', issues: (r.issues || []).map(String).slice(0, 5), at: Date.now(), fp: groundFp(s) };
    if (status === 'ok') ok++; else flagged++;
    // make sure the notes cite the supporting pages
    if (r.pages && !/^Source:/m.test(s.notes || '')) s.notes = ((s.notes || '').trim() + `\nSource: ${r.pages}`).trim();
  }
  deck.source.checkedAt = Date.now();
  return { ok, flagged, total: list.length };
}
async function runVerify(){
  const d = state.deck;
  toast('Checking every slide against the text…', 90000);
  try {
    checkpoint();
    const r = await verifyAgainstSource(d);
    if (!r) return;
    commitChange();
    refreshAll();
    toast(r.flagged
      ? `Checked ${r.total} slides: ${r.ok} supported by the text, ${r.flagged} need a look (open ✓ Check)`
      : `Checked ${r.total} slides: everything is supported by the text`, 10000);
    if ($('#check-modal').open) openDeckCheck();
  } catch (e){
    toast('Could not check against the text (' + (e.message || 'error') + ')');
  }
}

function planStatus(msg, err){
  const s = $('#plan-status');
  s.hidden = !msg;
  s.textContent = msg || '';
  s.classList.toggle('err', !!err);
}
async function openPlanModal(){
  pendingCourseLink = null;
  if (settings.planPresenter) $('#plan-presenter').value = settings.planPresenter;
  if (settings.planCourse) $('#plan-course').value = settings.planCourse;
  const about = await loadAboutMe();
  $('#plan-aboutme-state').textContent = about ? '' : '(none saved yet: open a slide and click 👤)';
  $('#plan-aboutme').disabled = !about;
  if (!about) $('#plan-aboutme').checked = false;
  planStatus('');
  await fillPlanBooks();
  $('#plan-modal').showModal();
  $('#plan-topic').focus();
}

/* check the one-to-one alignment the planner promises */
function planAlignment(deck){
  const objSlide = deck.slides.find(s => /objective/i.test(s.headline || ''));
  const nObj = objSlide ? objSlide.annotations.length : 0;
  const road = deck.slides.find(s => s.type === 'roadmap');
  const nRoad = road ? road.annotations.filter(a => !/quiz/i.test(a.text)).length : 0;
  const quiz = deck.slides.find(s => s.type === 'takeaway' && /quiz/i.test(s.headline || ''));
  const wrap = deck.slides.find(s => s.type === 'takeaway' && /wrap|big picture/i.test(s.headline || ''));
  const nQuiz = quiz ? quiz.annotations.length : 0, nWrap = wrap ? wrap.annotations.length : 0;
  const ok = nObj > 0 && [nRoad, nQuiz, nWrap].every(n => n === nObj);
  return { ok, nObj, nRoad, nQuiz, nWrap };
}

/* ---------- plan preview: review and reshape the plan before anything is built ----------
   Shows the plan as objective → topic → slides → quiz question → wrap-up point.
   Topics can be reordered or removed (objectives, roadmap, quiz and wrap-up stay
   in step), single slides removed, and one topic re-planned with an instruction,
   all before any image is fetched. */
let planCtx = null;     // { deck, topic, src, flags, aboutMe, fill, verify }

function planStructure(deck){
  const sl = deck.slides;
  const objSlide = sl.find(s => /objective/i.test(s.headline || '') && s.type === 'content');
  const road = sl.find(s => s.type === 'roadmap');
  const quiz = sl.find(s => s.type === 'takeaway' && /quiz/i.test(s.headline || ''));
  const wrap = sl.find(s => s.type === 'takeaway' && /wrap|big picture/i.test(s.headline || ''));
  const firstSec = sl.findIndex(s => s.type === 'section');
  const pre = firstSec < 0 ? sl.filter(s => s.type !== 'takeaway') : sl.slice(0, firstSec);
  const topics = [];
  if (firstSec >= 0){
    for (let i = firstSec; i < sl.length; i++){
      const s = sl[i];
      if (s.type === 'takeaway') break;
      if (s.type === 'section') topics.push({ section: s, slides: [] });
      else topics[topics.length - 1].slides.push(s);
    }
  }
  const post = sl.filter(s => s.type === 'takeaway');
  const roadPts = road ? road.annotations.filter(a => !/quiz/i.test(a.text)) : [];
  return { objSlide, road, quiz, wrap, pre, topics, post, roadPts };
}
/* put the deck's slide list back together, renumbering "#N." objectives and "Topic N:" sections */
function planReassemble(deck, st){
  st.topics.forEach((t, k) => {
    if (/^topic\s+\d+\s*:/i.test(t.section.headline || '')) t.section.headline = t.section.headline.replace(/^topic\s+\d+\s*:/i, `Topic ${k + 1}:`);
  });
  if (st.objSlide) st.objSlide.annotations.forEach((a, k) => {
    for (const f of ['text', 'full', 'orig']) if (a[f]) a[f] = a[f].replace(/^#\d+\./, `#${k + 1}.`);
  });
  deck.slides = [...st.pre, ...st.topics.flatMap(t => [t.section, ...t.slides]), ...st.post];
}
/* move or remove the k-th entry of each aligned list (objective, roadmap stop, quiz question, wrap-up point) */
function planAlignedLists(st){
  const lists = [];
  if (st.objSlide) lists.push(st.objSlide.annotations);
  if (st.quiz) lists.push(st.quiz.annotations);
  if (st.wrap) lists.push(st.wrap.annotations);
  return lists;
}
function planMoveTopic(k, dir){
  const d = planCtx.deck, st = planStructure(d), j = k + dir;
  if (j < 0 || j >= st.topics.length) return;
  [st.topics[k], st.topics[j]] = [st.topics[j], st.topics[k]];
  for (const l of planAlignedLists(st)) if (l[k] && l[j]) [l[k], l[j]] = [l[j], l[k]];
  if (st.road && st.roadPts[k] && st.roadPts[j]){
    const a = st.road.annotations, ia = a.indexOf(st.roadPts[k]), ib = a.indexOf(st.roadPts[j]);
    [a[ia], a[ib]] = [a[ib], a[ia]];
  }
  planReassemble(d, st);
  renderPlanPreview();
}
function planRemoveTopic(k){
  const d = planCtx.deck, st = planStructure(d);
  if (st.topics.length <= 1) return;
  if (!confirm(`Remove “${st.topics[k].section.headline}” and its ${st.topics[k].slides.length} slides, with its objective, quiz question and wrap-up point?`)) return;
  for (const l of planAlignedLists(st)) if (l.length === st.topics.length) l.splice(k, 1);
  if (st.road && st.roadPts.length === st.topics.length) st.road.annotations.splice(st.road.annotations.indexOf(st.roadPts[k]), 1);
  st.topics.splice(k, 1);
  planReassemble(d, st);
  renderPlanPreview();
}
function planRemoveSlide(id){
  const d = planCtx.deck;
  d.slides = d.slides.filter(s => s.id !== id);
  renderPlanPreview();
}

const REPLAN_SYS = OUTLINE_FORMAT_SPEC + `

You are re-planning ONE topic of a lecture that is otherwise already planned. Write only that topic's slides, as outline slides numbered from 1:
- First a TYPE: section slide whose HEADLINE is exactly the topic heading given.
- Then 5-9 TYPE: content slides teaching the topic's objective, in the same style as the rest of the lecture: LAYOUT: scene for 2-6 organisms or objects side by side (POINTS as "Label | exact subject"), LAYOUT: profile for one taxonomic group, the default annotated layout for one subject with 2-4 short labels, series slides (same HEADLINE on consecutive slides) where a concept needs unpacking, and one class question or demo (LAYOUT: quote, the question in CALLOUT). Use board notes for definitions or labelled numbers without a picture, and never comparison, table, timeline, panels, band or gallery.
- Every content slide has a CALLOUT bottom line (at most 12 words; about one in four a cliffhanger starting or ending with "…"), short concrete POINTS, and a FIGURE naming the exact subject. Add ROOTS / SAY where a technical term is introduced.
- Follow the TEACHER'S REQUEST above all.
- Do not write a title, roadmap, quiz or wrap-up slide, and do not repeat what the other topics already cover.
- No em dashes. Output ONLY the outline slides. No commentary, no code fences.`;

async function planRedoTopic(k){
  const d = planCtx.deck, st = planStructure(d), t = st.topics[k];
  const ask = prompt(`Re-plan “${t.section.headline}”.\nWhat should change? (e.g. "fewer slides, more on sea urchins", "add a demo", or leave blank for a fresh take)`, '');
  if (ask === null) return;
  const src = planCtx.src;
  const obj = st.objSlide && st.objSlide.annotations[k] ? (st.objSlide.annotations[k].full || st.objSlide.annotations[k].text) : '';
  const user = [
    `LECTURE: ${planCtx.topic}`,
    `TOPIC HEADING: ${t.section.headline}`,
    obj ? `THIS TOPIC'S OBJECTIVE: ${obj}` : '',
    `TEACHER'S REQUEST: ${ask.trim() || 'Take a fresh approach to this topic.'}`,
    'THE CURRENT VERSION OF THIS TOPIC (to improve on):\n' + t.slides.map(s => `- ${s.headline}${s.callout ? ' → ' + s.callout : ''}`).join('\n'),
    'THE OTHER TOPICS (do not repeat their content):\n' + st.topics.filter((x, i) => i !== k)
      .map(x => `${x.section.headline}: ${x.slides.map(s => s.headline).filter(Boolean).join('; ')}`).join('\n'),
    src ? `SOURCE TEXT (${src.book}, pp. ${src.from}–${src.to}):\n` + src.text : '',
  ].filter(Boolean).join('\n\n');
  planPrevStatus(`Re-planning “${t.section.headline}”…`);
  planPrevBusy(true);
  try {
    const raw = await anthropicMessage({ system: REPLAN_SYS + (src ? GROUND_SYS : ''), user, maxTokens: 5000 });
    const part = parseOutline('# x\n' + raw.replace(/^```[\w]*\n?|\n?```$/g, '').trim());
    const slides = part.slides.filter(s => s.type === 'content');
    if (!slides.length){ planPrevStatus('The new version came back empty, so the topic was left as it was', true); return; }
    const st2 = planStructure(d);                      // the plan may have changed while waiting
    const t2 = st2.topics.find(x => x.section.id === t.section.id);
    if (!t2) return;
    t2.slides = slides;
    planReassemble(d, st2);
    planPrevStatus(`“${t.section.headline}” re-planned: ${slides.length} slides`);
    renderPlanPreview();
  } catch (e){
    planPrevStatus('Could not re-plan that topic (' + (e.message || 'error') + ')', true);
  } finally { planPrevBusy(false); }
}

function planPrevStatus(msg, err){
  const s = $('#planprev-status');
  s.hidden = !msg;
  s.textContent = msg || '';
  s.classList.toggle('err', !!err);
}
function planPrevBusy(on){ $$('#planprev-modal button').forEach(b => { if (b.id !== 'planprev-cancel') b.disabled = on; }); }
function slideSourcePages(s){ const m = (s.notes || '').match(/^Source:\s*(.+)$/m); return m ? m[1].trim() : ''; }
function planSlideKind(s){
  if (s.layout === 'scene') return 'scene';
  if (s.layout === 'profile') return 'group';
  if (s.layout === 'statement') return /\?|demo/i.test(s.headline || '') ? 'class question' : 'statement';
  return s.layout || 'figure';
}
function openPlanPreview(){
  planPrevStatus('');
  renderPlanPreview();
  $('#planprev-modal').showModal();
}
function renderPlanPreview(){
  const d = planCtx.deck, st = planStructure(d), body = $('#planprev-body');
  body.innerHTML = '';
  const align = planAlignment(d);
  const nContent = d.slides.filter(s => s.type === 'content').length;
  const sum = $('#planprev-summary');
  sum.textContent = `${d.title}: ${d.slides.length} slides in ${st.topics.length} topic${st.topics.length === 1 ? '' : 's'}`
    + (planCtx.src ? `, built from ${planCtx.src.book} pp. ${planCtx.src.from}–${planCtx.src.to}` : '')
    + (align.ok ? '. Objectives, topics, quiz and wrap-up line up one to one.'
      : `. ⚠ Not lined up: ${align.nObj} objectives, ${align.nRoad} roadmap topics, ${align.nQuiz} quiz questions, ${align.nWrap} wrap-up points.`);
  sum.className = 'check-summary' + (align.ok ? ' ok' : '');
  const txt = a => a ? (a.full || a.text || '') : '';
  const row = (label, value) => { const r = el('div', 'pp-row'); r.appendChild(el('span', 'pp-k', '', label)); r.appendChild(el('span', 'pp-v', '', value || '—')); return r; };
  // opening
  const open = el('div', 'pp-card');
  open.appendChild(el('div', 'pp-head', '', 'Opening'));
  const ul0 = el('ul', 'pp-slides');
  for (const s of st.pre) ul0.appendChild(el('li', '', '', `${s.type === 'content' ? '' : s.type + ': '}${s.headline || d.title}${s.type === 'title' && s.callout ? ' — ' + s.callout : ''}`));
  if (planCtx.aboutMe) ul0.insertBefore(el('li', 'pp-dim', '', 'your About-me slide (added after the title)'), ul0.children[1] || null);
  open.appendChild(ul0);
  body.appendChild(open);
  // topics
  st.topics.forEach((t, k) => {
    const card = el('div', 'pp-card');
    const head = el('div', 'pp-head');
    head.appendChild(el('span', 'pp-title', '', t.section.headline || `Topic ${k + 1}`));
    head.appendChild(el('span', 'pp-count', '', `${t.slides.length} slide${t.slides.length === 1 ? '' : 's'}`));
    const btn = (label, title, fn, cls = '') => { const b = el('button', 'btn small ' + cls, '', label); b.type = 'button'; b.title = title; b.addEventListener('click', fn); head.appendChild(b); return b; };
    btn('↑', 'Move this topic earlier', () => planMoveTopic(k, -1)).disabled = k === 0;
    btn('↓', 'Move this topic later', () => planMoveTopic(k, 1)).disabled = k === st.topics.length - 1;
    btn('✨ Redo', 'Re-plan just this topic, with an instruction', () => planRedoTopic(k));
    btn('✕', 'Remove this topic', () => planRemoveTopic(k), 'danger').disabled = st.topics.length <= 1;
    card.appendChild(head);
    card.appendChild(row('Objective', txt(st.objSlide && st.objSlide.annotations[k])));
    const ul = el('ul', 'pp-slides');
    let prevHead = null;
    for (const s of t.slides){
      const li = el('li');
      const series = prevHead && s.headline === prevHead;
      li.appendChild(el('span', 'pp-kind', '', series ? '↳ series' : planSlideKind(s)));
      const main = el('span', 'pp-main');
      main.appendChild(el('span', '', '', s.headline || '(no headline)'));
      if (s.callout) main.appendChild(el('span', 'pp-bottom', '', ' → ' + s.callout));
      li.appendChild(main);
      const pg = slideSourcePages(s);
      if (pg) li.appendChild(el('span', 'pp-pages', '', pg));
      const x = el('button', 'pp-x', '', '✕'); x.type = 'button'; x.title = 'Remove this slide';
      x.addEventListener('click', () => planRemoveSlide(s.id));
      li.appendChild(x);
      ul.appendChild(li);
      prevHead = s.headline;
    }
    card.appendChild(ul);
    card.appendChild(row('Quiz', txt(st.quiz && st.quiz.annotations[k])));
    card.appendChild(row('Wrap-up', txt(st.wrap && st.wrap.annotations[k])));
    body.appendChild(card);
  });
  if (!st.topics.length) body.appendChild(el('p', 'modal-sub', '', `This plan has no topic sections. It has ${nContent} content slides; you can still build it, or open it as text to restructure.`));
}
/* build the reviewed plan into a deck */
async function planBuildFromPreview(){
  const c = planCtx;
  if (!c) return;
  const deck = c.deck;
  // the look of the model deck: frame, plain labels, open bottom lines
  deck.frame = true; deck.labelStyle = 'plain'; deck.bottomStyle = 'open'; deck.carryRoots = true;
  const outline = deckToOutline(deck);
  if (c.aboutMe){
    const about = await loadAboutMe();
    if (about){
      const at = deck.slides.findIndex(s => s.type === 'title');
      deck.slides.splice(at + 1, 0, cloneSlideFresh(about));
    }
  }
  deck.origin = { outline, fp: structureFingerprint(deck), at: Date.now() };
  if (c.src) deck.source = { book: c.src.book, from: c.src.from, to: c.src.to };
  courseLinkBuiltDeck(deck);                // built from a course plan: link the two
  const align = planAlignment(deck);
  $('#planprev-modal').close();
  planCtx = null;
  openDeck(deck);
  addRoadmapRecaps();                       // the roadmap returns before each topic, current stop highlighted
  const warn = align.ok ? '' : ` Check the alignment: ${align.nObj} objectives, ${align.nRoad} roadmap topics, ${align.nQuiz} quiz questions, ${align.nWrap} wrap-up points.`;
  toast(`Built ${state.deck.slides.length} slides.${warn}`, 9000);
  if (c.fill){
    openFillFigures();
    if ($('#fill-modal').open) fillAuto();
  }
  if (c.verify) runVerify();                // fact-check runs alongside the image search
}
function planPreviewAsText(){
  $('#outline-text').value = deckToOutline(planCtx.deck);
  $('#planprev-modal').close();
  planCtx = null;
  showScreen('outline');
  toast('The plan is in the outline box. Edit it, then Build deck →', 8000);
}

async function planLecture(){
  const groundBook = $('#plan-book').value;
  let topic = $('#plan-topic').value.trim();
  if (!topic && groundBook && $('#plan-chapter').value !== 'all'){
    const m = bookMeta.find(b => b.book === groundBook);
    const c = m && m.chapters[+$('#plan-chapter').value];
    if (c) topic = c.title.replace(/^(chapter|ch\.)\s*[\divxlc]+\s*[:.\-–]?\s*/i, '');
  }
  if (!topic){ planStatus('Give the lecture a topic (or pick a chapter) first', true); return; }
  if (!settings.anthropicKey){ planStatus('Add your Anthropic API key in Settings (⚙) to plan a lecture', true); return; }
  const course = $('#plan-course').value.trim(), presenter = $('#plan-presenter').value.trim();
  settings.planPresenter = presenter; settings.planCourse = course;
  localStorage.setItem(LS.settings, JSON.stringify(settings));
  const objectives = $('#plan-objectives').value.split('\n').map(l => l.replace(/^\s*(#?\d+[.)]?|[-*•])\s*/, '').trim()).filter(Boolean);
  const n = objectives.length || +$('#plan-n').value || 4;
  const flags = { hook: $('#plan-hook').checked, active: $('#plan-active').checked, analogy: $('#plan-analogy').checked };

  // the chosen chapter / reading, with page markers
  let src = null;
  if (groundBook){
    const from = +$('#plan-from').value, to = +$('#plan-to').value;
    if (!from || !to || to < from){ planStatus('Check the page range', true); return; }
    src = await sourceText(groundBook, from, to);
    if (!src || !src.text.trim()){ planStatus('No text found on those pages', true); return; }
    src.book = groundBook; src.from = from; src.to = to;
  }
  // textbook figures: those on the chosen pages, else ones matching the topic
  let figs = [];
  try {
    await loadFigLib();
    const pool = src
      ? figLib.filter(f => f.book === src.book && f.page >= src.pdfFrom && f.page <= src.pdfTo)
      : await figLibMatchText(topic + ' ' + objectives.join(' '), 30);
    figs = pool.filter(f => f.caption).slice(0, 40).map(f => {
      const m = (bookMeta || []).find(b => b.book === f.book);
      return `p. ${printedPage(m, f.page)}: ${f.caption.slice(0, 160)}`;
    });
  } catch (e){}
  const taste = loadTaste();
  const srcPaste = $('#plan-source').value.trim().slice(0, 40000);
  const user = [
    `TOPIC: ${topic}`,
    course ? `COURSE: ${course}` : '',
    presenter ? `PRESENTER: ${presenter}` : '',
    objectives.length
      ? `LECTURE OBJECTIVES (use exactly these ${n}, in this order):\n` + objectives.map((o, i) => `#${i + 1}. ${o}`).join('\n')
      : `LECTURE OBJECTIVES: propose ${n} clear, measurable objectives for this topic.`,
    $('#plan-course-obj').value.trim() ? 'COURSE OBJECTIVES:\n' + $('#plan-course-obj').value.trim() : '',
    `OPTIONS: hook and reveal ${flags.hook ? 'YES' : 'NO'}; active beats ${flags.active ? 'YES' : 'NO'}; analogies ${flags.analogy ? 'YES' : 'NO'}.`,
    'LENGTH: about 40 slides in total.',
    figs.length ? 'TEXTBOOK FIGURES (captions available in the course textbook):\n' + figs.join('\n') : '',
    taste && taste.profile ? "TEACHER'S STYLE PROFILE:\n" + taste.profile : '',
    srcPaste ? (src ? 'TEACHER\'S NOTES (use for emphasis and framing; facts still come from the SOURCE TEXT):\n' : 'SOURCE MATERIAL (build the content from this where it applies):\n') + srcPaste : '',
    src ? `SOURCE TEXT (${src.book}, pp. ${src.from}–${src.to}):\n` + src.text : '',
  ].filter(Boolean).join('\n\n');

  const go = $('#plan-go');
  go.disabled = true;
  planStatus(src
    ? `Reading pp. ${src.from}–${src.to} and planning the lecture from it. This takes a minute or two…${src.trimmed ? ' (Long range: only the first part fits.)' : ''}`
    : 'Planning the lecture. This takes about a minute…');
  try {
    const raw = await anthropicMessage({ system: PLAN_SYS + (src ? GROUND_SYS : ''), user, maxTokens: 12000 });
    let outline = raw.replace(/^```[\w]*\n?|\n?```$/g, '').trim();
    if (!/^#\s/m.test(outline)) outline = `# ${topic}\n` + outline;
    if (presenter && !/^presenter\s*:/im.test(outline)) outline = outline.replace(/^(#.*\n)/, `$1Presenter: ${presenter}\n`);
    if (course && !/^date\s*:/im.test(outline)) outline = outline.replace(/^(#.*\n)/, `$1Date: ${course}\n`);
    $('#outline-text').value = outline;
    if (!$('#plan-build').checked){
      $('#plan-modal').close();
      showScreen('outline');
      toast('Lecture planned. Review the outline, then Build deck →', 8000);
      return;
    }
    const deck = parseOutline(outline);
    if (!deck.slides.length){ planStatus('The plan came back empty. Try again', true); return; }
    if (presenter) deck.presenter = presenter;
    if (course) deck.date = course;
    planCtx = { deck, topic, src, flags, aboutMe: $('#plan-aboutme').checked, fill: $('#plan-fill').checked, verify: !!(src && $('#plan-verify').checked) };
    $('#plan-modal').close();
    openPlanPreview();
  } catch (e){
    planStatus('Could not plan the lecture (' + (e.message || 'error') + ')', true);
  } finally {
    go.disabled = false;
  }
}

/* ================= lecture "taste" (Phase 1) =================
   Two signals capture the user's taste: (1) how they reshape a generated
   outline into the final deck structure, and (2) how they arrange labels.
   Fingerprints are computed locally (no images sent); Claude only synthesizes. */

function wordsOf(s){ return (s || '').trim().split(/\s+/).filter(Boolean); }

/* structural shape of a deck — used both as the at-creation baseline and the
   final-state measurement, so the two can be diffed */
function structureFingerprint(deck){
  const t = { title:0, roadmap:0, section:0, content:0, takeaway:0 };
  const layouts = {};
  let sections = 0;
  for (const s of deck.slides){
    t[s.type] = (t[s.type] || 0) + 1;
    if (s.type === 'section') sections++;
    if (s.type === 'content'){
      const lay = effContentLayout(s) || 'annotated';
      layouts[lay] = (layouts[lay] || 0) + 1;
    }
  }
  return {
    slides: deck.slides.length, byType: t, sections,
    contentPerSection: sections ? +(t.content / sections).toFixed(2) : t.content,
    layouts, hasRoadmap: t.roadmap > 0,
    endsTakeaway: deck.slides.length > 0 && deck.slides[deck.slides.length - 1].type === 'takeaway',
  };
}

/* how labels are worded and arranged — the second taste pillar. Works on any
   deck (the baseline is trivially "all full text, auto-placed"). */
function labelFingerprint(deck){
  const content = deck.slides.filter(s => s.type === 'content');
  let slidesWithLabels = 0, totLabels = 0, truncated = 0, split = 0, manualPos = 0;
  const wordCounts = [], truncRatios = [], widths = [];
  const pos = { left:0, center:0, right:0 };
  for (const s of content){
    const anns = s.annotations || [];
    if (anns.length) slidesWithLabels++;
    for (const a of anns){
      totLabels++;
      const fullW = wordsOf(a.full || a.text || '').length;
      const origW = wordsOf(a.orig || a.full || a.text || '').length;
      wordCounts.push(fullW);
      if (origW > 0){ truncRatios.push(fullW / origW); if (fullW < origW) truncated++; }
      if (a.splitOf) split++;
      if (a.x != null || a.y != null) manualPos++;
      if (a.w != null) widths.push(a.w);
      if (a.x != null) pos[a.x < SLIDE_W * 0.38 ? 'left' : a.x > SLIDE_W * 0.62 ? 'right' : 'center']++;
    }
  }
  const avg = arr => arr.length ? +(arr.reduce((x, y) => x + y, 0) / arr.length).toFixed(2) : null;
  const pct = n => totLabels ? +(100 * n / totLabels).toFixed(0) : 0;
  return {
    contentSlides: content.length, slidesWithLabels, totalLabels: totLabels,
    avgLabelsPerLabeledSlide: slidesWithLabels ? +(totLabels / slidesWithLabels).toFixed(2) : 0,
    labelWordCount: { avg: avg(wordCounts), min: wordCounts.length ? Math.min(...wordCounts) : null,
                      max: wordCounts.length ? Math.max(...wordCounts) : null },
    avgTruncationRatio: avg(truncRatios),   // 1 = untouched, lower = trimmed harder
    pctTruncated: pct(truncated), pctSplit: pct(split), pctManualPositioned: pct(manualPos),
    positionBias: pos, avgChipWidth: avg(widths),
  };
}

/* the outline→deck structural delta, when a baseline was captured at creation */
function deckDelta(deck){
  if (!deck.origin || !deck.origin.fp) return null;
  const base = deck.origin.fp, cur = structureFingerprint(deck);
  const layoutChanges = {};
  new Set([...Object.keys(base.layouts || {}), ...Object.keys(cur.layouts || {})]).forEach(k => {
    const d = (cur.layouts[k] || 0) - (base.layouts[k] || 0); if (d) layoutChanges[k] = d;
  });
  return {
    baselineSlides: base.slides, finalSlides: cur.slides, slidesAdded: cur.slides - base.slides,
    contentPerSection: { from: base.contentPerSection, to: cur.contentPerSection },
    layoutChanges,
  };
}

function deckTasteSample(deck){
  return {
    title: deck.title || 'Untitled', accent: deck.accent,
    background: !!(deck.background && deck.background.src), motion: !!deck.motion,
    structure: structureFingerprint(deck),
    outlineToDeck: deckDelta(deck),     // null = no baseline recorded for this deck
    labels: labelFingerprint(deck),
  };
}

function loadTaste(){ try { return JSON.parse(localStorage.getItem(LS.taste) || 'null'); } catch (e){ return null; } }

/* ---------- Anthropic API plumbing ----------
   apiFetch: retries when the service is busy (429 / 529 / 5xx) or the network
   blips, waiting as long as the service asks, so a burst of calls (Auto-fill
   runs three slides at once) doesn't silently skip slides.
   anthropicMessage: text in, text out. If a long reply is cut off at the
   length limit it asks the model to carry on and stitches the parts together,
   so a 40-slide plan can't quietly come back as a 25-slide deck. */
const AI_MODELS = [
  { id: 'claude-sonnet-5', label: 'Sonnet 5 (recommended)' },
  { id: 'claude-opus-5-5', label: 'Opus 5.5 (most capable, costs more)' },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5 (fastest, cheapest)' },
  { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6 (older)' },
];
const AI_FALLBACK_MODEL = 'claude-sonnet-4-6';
function aiModel(){ return settings.aiModel || AI_MODELS[0].id; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function apiFetch(url, opts, tries = 5){
  let lastErr = null;
  for (let k = 0; k < tries; k++){
    let res;
    try { res = await fetch(url, opts); }
    catch (e){                                   // network blip
      lastErr = e;
      if (k >= 2) throw e;
      await sleep(1200 * (k + 1));
      continue;
    }
    if (![429, 500, 502, 503, 529].includes(res.status) || k === tries - 1) return res;
    const ra = parseFloat(res.headers && res.headers.get && res.headers.get('retry-after'));
    await sleep(Math.min(30000, (ra > 0 ? ra * 1000 : 1500 * Math.pow(2, k)) + Math.random() * 400));
  }
  throw lastErr || new Error('API unavailable');
}
function apiErrorText(status){
  return status === 401 ? 'API 401 — check your key'
    : status === 429 ? 'the AI service is rate-limiting this key; wait a minute and try again'
    : status === 529 || status >= 500 ? 'the AI service is overloaded right now; try again shortly'
    : 'API ' + status;
}
async function anthropicMessage({ system, user, maxTokens = 1500, model }){
  const key = settings.anthropicKey;
  if (!key) throw new Error('Add your Anthropic API key in Settings');
  let useModel = model || aiModel();
  const messages = [{ role: 'user', content: user }];
  let out = '';
  for (let part = 0; part < 4; part++){
    let res = await apiFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key,
        'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: useModel, max_tokens: maxTokens, system, messages }),
    });
    // a model this key can't use: fall back once to the older default rather than failing
    if (res.status === 404 && useModel !== AI_FALLBACK_MODEL && !model){
      useModel = AI_FALLBACK_MODEL;
      part--;
      continue;
    }
    if (!res.ok) throw new Error(apiErrorText(res.status));
    const j = await res.json();
    const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
    out += text;
    if (j.stop_reason !== 'max_tokens' || !text.trim()) break;
    // cut off at the length limit: hand the partial reply back and ask it to carry on
    messages.length = 1;
    messages.push({ role: 'assistant', content: out.replace(/\s+$/, '') });
    messages.push({ role: 'user', content: 'Your reply was cut off at the length limit. Continue from exactly where it stopped: do not repeat anything already written, do not add any comment, and keep the same format. If the last line was unfinished, start by completing that line.' });
    // a cut mid-line is joined directly; a cut at a line end keeps its line break
    out = /\n\s*$/.test(out) ? out.replace(/\s+$/, '') + '\n' : out.replace(/\s+$/, '');
  }
  return out.trim();
}

const TASTE_SYS = `You are building an evolving "lecture-design taste profile" for one teacher who builds image-first slide decks in an app called LectureFlow.

You receive compact JSON fingerprints of the decks they consider their best work. Two signals matter most:
1. outlineToDeck — how they transform a generated starting outline into the final deck structure (how many slides they add, how they split headings across slides, which content layouts they switch to). null means no baseline was recorded for that deck — rely on its final "structure" instead.
2. labels — how they word and arrange the annotation labels around figures: how many per slide, how hard they trim them (avgTruncationRatio: 1.0 = untouched, lower = trimmed harder; labelWordCount in words), how often they split a label into a follow-up, how often they hand-place them, and where they sit (positionBias).

Write a concise, concrete, REUSABLE taste profile the app can later use to make implementable suggestions. Prefer specific numbers and rules ("splits most headings into 2 slides", "trims labels to ~45% of source, ~4 words", "keeps 3–4 labels per slide, hand-placed left and right of the figure") over vague praise. Note consistent patterns AND flag where the decks disagree (low-confidence areas). If a PREVIOUS PROFILE is supplied, refine and update it rather than starting over. Output plain text with a few short bullet sections, under ~350 words.`;

async function analyzeTaste(){
  const starred = deckIndex().filter(e => e.starred);
  if (starred.length < 2){ toast('Star at least 2 finished decks first'); return null; }
  const samples = [];
  for (const e of starred){ const d = await loadDeck(e.id); if (d) samples.push(deckTasteSample(d)); }
  if (!samples.length){ toast('Could not load the starred decks'); return null; }
  const prev = loadTaste();
  const user = (prev && prev.profile ? 'PREVIOUS PROFILE (refine this):\n' + prev.profile + '\n\n' : '')
    + 'STARRED DECK FINGERPRINTS:\n' + JSON.stringify(samples, null, 1);
  const profile = await anthropicMessage({ system: TASTE_SYS, user, maxTokens: 1200 });
  const rec = { profile, decks: starred.map(e => e.id), at: Date.now(), count: samples.length };
  localStorage.setItem(LS.taste, JSON.stringify(rec));
  return rec;
}

function toggleStar(id){
  const idx = deckIndex();
  const e = idx.find(x => x.id === id);
  if (!e) return;
  e.starred = !e.starred;
  saveIndex(idx);
  renderHome();
  toast(e.starred ? 'Starred — this deck now shapes your taste profile' : 'Unstarred');
}

/* ---- smart, taste-aware label trimming (the friction-killer) ---- */
const SMART_TRIM_SYS = `You lightly edit lecture-slide annotation labels for concision. This is a polish pass, not a summary: most of each label should survive. Only step in when a label is genuinely overlong — more than about 18 words — and even then trim it to roughly 12–18 words that still read as a complete sentence or full thought, keeping the claim, its context, and any names or numbers. Cut only unmistakable filler: hedges, repeated words, parenthetical asides. You may rephrase slightly for flow, but prefer the author's own wording; never invent facts or change the meaning. If a label is 18 words or fewer, return it EXACTLY unchanged — when in doubt, leave it alone. Return ONLY JSON in the form {"labels":[{"id":"<id>","short":"<short label>"}]} and nothing else.`;

/* shorten every label on a slide in one call, matched to the learned taste.
   a.orig keeps the full original, so this is non-destructive and restorable. */
async function smartTrimSlide(slide){
  if (!slide || slide.type !== 'content'){ toast('Open a content slide to trim its labels'); return; }
  const anns = (slide.annotations || []).filter(a => (a.orig || a.full || a.text || '').trim());
  if (!anns.length){ toast('No labels to trim on this slide'); return; }
  if (!settings.anthropicKey){ toast('Add your Anthropic API key in Settings to use Trim labels'); return; }
  const taste = loadTaste();
  const labels = anns.map(a => ({ id: a.id, text: (a.orig || a.full || a.text).trim() }));
  let sys = SMART_TRIM_SYS;
  if (taste && taste.profile)
    sys += "\n\nThe author's established label style — match its voice and phrasing, but keep the light-touch length rules above:\n" + taste.profile;
  const user = `Slide heading: ${slide.headline || '(none)'}\nCentral figure: ${slide.figure || '(none)'}\n\n`
    + `Shorten each of these labels, keeping its id:\n` + JSON.stringify(labels);
  toast('Trimming labels in your style…', 12000);
  try {
    const raw = await anthropicMessage({ system: sys, user, maxTokens: 800 });
    const m = raw.match(/\{[\s\S]*\}/);
    const data = JSON.parse(m ? m[0] : raw);
    const byId = {};
    (data.labels || []).forEach(x => { if (x && x.id) byId[x.id] = String(x.short || '').trim(); });
    checkpoint();
    let n = 0;
    for (const a of anns){
      const short = byId[a.id];
      if (!short || short === (a.full || '').trim()) continue;
      if (!a.orig) a.orig = (a.full || a.text || '').trim();   // snapshot the full original once
      a.full = short;
      n++;
    }
    save(); renderEditor();
    toast(n ? `Trimmed ${n} label${n === 1 ? '' : 's'} — full text kept in notes; undo or re-cut anytime`
            : 'Labels already look tight — no changes');
  } catch (e){
    toast('Smart trim failed — ' + (e.message || 'try again'));
  }
}

/* ================= layout geometry (shared by DOM renderer & PPTX export) ================= */

// text-length estimators below use the plain-text rendering of any $...$ /
// $$...$$ math (compact TeX source like "\frac{dN}{dt}" reads much shorter
// than it typesets) so layout stays close for equation-bearing slides
function estimateAnnH(text){
  const lines = Math.max(1, Math.ceil((mathToPlainText(text) || ' ').length / 23));
  return 10 + lines * 25;
}
// the full original point if there is one, else the (already short) text —
// used by the Annotated figure chips, which auto-size to show the whole point
/* "#1. Text" / "1) Text" → "Text" (numbered rows draw their own number) */
function stripLeadNum(t){ return String(t || '').replace(/^\s*#?\d{1,2}[.)]\s+/, ''); }
function annDisplayText(a){
  return (a.full && a.full.trim()) ? a.full : a.text;
}
// height of a filled "chip" label box that fits its text at the given width/font-size
/* characters a line of text takes up on the slide, counting the extra room a
   fill-in blank reserves (about 1.4× its words) */
function fillLen(text){
  const t = mathToPlainText(String(text || ''));
  let extra = 0;
  for (const m of t.matchAll(FILL_RE)) extra += m[1].length * 0.4 - 4;
  return Math.max(1, t.length + extra);
}
function chipBoxH(text, w, fs, padY){
  const charsPerLine = Math.max(4, Math.floor(w / (fs * 0.56)));
  const lines = Math.max(1, Math.ceil(fillLen(text) / charsPerLine));
  return lines * fs * (hasFill(text) ? 1.6 : 1.42) + padY * 2;
}
/* the width an auto-sized chip takes (aiming for about two lines), shared by the
   layout and the renderer so stacked chips never overlap */
function chipAutoW(text, fs, cap){
  return Math.max(80, Math.min(Math.max(300, cap || 0), Math.round(fillLen(text) * fs * 0.3 + 40)));
}
function figRectOf(slide){
  if (!slide.images.length) return { ...FIGZONE };
  let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
  for (const im of slide.images){
    x1 = Math.min(x1, im.x); y1 = Math.min(y1, im.y);
    x2 = Math.max(x2, im.x + im.w); y2 = Math.max(y2, im.y + im.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
function rectEdgePoint(rect, from){
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  const dx = from.x - cx, dy = from.y - cy;
  const sx = Math.abs(dx) / (rect.w / 2 || 1), sy = Math.abs(dy) / (rect.h / 2 || 1);
  const s = Math.max(sx, sy, 0.0001);
  return { x: cx + dx / s * 0.94, y: cy + dy / s * 0.94 };
}
/* connector anchor on the label + target on the figure */
function connectorFor(fig, pos, h){
  const cxL = pos.x + ANN_W / 2, cyL = pos.y + h / 2;
  let a;
  if (cxL < fig.x)                a = { x: pos.x + ANN_W + 10, y: cyL };
  else if (cxL > fig.x + fig.w)   a = { x: pos.x - 10,         y: cyL };
  else if (cyL < fig.y)           a = { x: cxL,                y: pos.y + h + 8 };
  else                            a = { x: cxL,                y: pos.y - 10 };
  return { a, t: rectEdgePoint(fig, a) };
}
/* where a leader line should exit a label box, given the point it aims at */
function leaderStart(pos, w, h, target){
  const cx = pos.x + w / 2, cy = pos.y + h / 2;
  const dx = target.x - cx, dy = target.y - cy;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? { x: pos.x + w + 10, y: cy } : { x: pos.x - 10, y: cy };
  return dy >= 0 ? { x: cx, y: pos.y + h + 8 } : { x: cx, y: pos.y - 10 };
}
/* leader endpoints for one annotation: a pinned hotspot (anchor, normalized
   within the figure box) wins over the default figure-edge target. Shared by
   the DOM renderer and the PPTX exporter so pins export faithfully. */
function annLeader(fig, ann, pos, w, h){
  if (ann && ann.anchor){
    const t = { x: fig.x + clamp(ann.anchor.x, 0, 1) * fig.w, y: fig.y + clamp(ann.anchor.y, 0, 1) * fig.h };
    return { a: leaderStart(pos, w, h, t), t };
  }
  return connectorFor(fig, pos, h);
}
function panelGrid(n, hasCallout){
  const x0 = 80, x1 = 1200, y0 = 168, y1 = hasCallout ? 596 : 652, gap = 20;
  const cols = n <= 4 ? 2 : 3;
  const rows = Math.max(1, Math.ceil(n / cols));
  const w = (x1 - x0 - (cols - 1) * gap) / cols;
  const h = (y1 - y0 - (rows - 1) * gap) / rows;
  const rects = [];
  for (let i = 0; i < n; i++){
    const c = i % cols, r = Math.floor(i / cols);
    rects.push({ x: x0 + c * (w + gap), y: y0 + r * (h + gap), w, h });
  }
  return rects;
}
/* a panel's bold title and (optional) detail line, without repeating the title:
   "Contaminant" + "Contaminant: above normal…" → detail "above normal…";
   a label that is just the start of the full point shows the whole point */
function panelParts(a){
  const t = (a.text || '').trim(), f = (a.full || '').trim();
  if (!f || f === t) return { title: t, detail: '' };
  if (f.toLowerCase().startsWith(t.toLowerCase())){
    const rest = f.slice(t.length);
    if (/^\s*[:—–-]\s*/.test(rest)) return { title: t, detail: rest.replace(/^\s*[:—–-]\s*/, '') };
    return { title: f, detail: '' };
  }
  return { title: t, detail: f };
}
/* size panel text to the panel and shrink each row of panels to its content,
   so cards aren't big empty boxes with a line of small print at the top */
function fitPanels(slide, rects){
  const anns = slide.annotations;
  const lines = (txt, w, fs) => Math.max(1, Math.ceil(fillLen(txt) * fs * 0.56 / Math.max(80, w - 44)));
  let tfs = 30;
  for (; tfs > 20; tfs -= 2){
    if (rects.every((r, i) => { const p = panelParts(anns[i] || {}); return lines(p.title, r.w, tfs) <= 3; })) break;
  }
  const dfs = Math.max(18, Math.min(21, tfs - 6));
  const need = rects.map((r, i) => {
    const p = panelParts(anns[i] || {});
    return 40 + 30 + lines(p.title, r.w, tfs) * tfs * 1.28 + (p.detail ? 10 + lines(p.detail, r.w, dfs) * dfs * 1.42 : 0);
  });
  const rowsY = [...new Set(rects.map(r => r.y))].sort((a, b) => a - b);
  const rowH = rowsY.map(y => Math.max(110, ...rects.map((r, i) => r.y === y ? Math.min(r.h, need[i]) : 0)));
  const y0 = rowsY[0] || 168, gap = 20, ys = {};
  let y = y0; rowsY.forEach((ry, k) => { ys[ry] = y; y += rowH[k] + gap; });
  return rects.map(r => ({ ...r, y: ys[r.y], h: rowH[rowsY.indexOf(r.y)], tfs, dfs }));
}
/* points as plain stacked lines in a column, largest size that fits */
function stackLines(anns, x, top, w, bottom, maxFs, minFs){
  const hOf = (a, f) => Math.max(1, Math.ceil(fillLen(annDisplayText(a)) / Math.floor((w - 10) / (f * 0.56)))) * f * 1.4;
  let f = maxFs;
  for (; f > minFs; f -= 2){
    if (top + anns.reduce((t, a) => t + hOf(a, f), 0) + Math.max(0, anns.length - 1) * f * 0.8 <= bottom) break;
  }
  let y = top;
  return anns.map(a => { const r = { x, y: Math.round(y), w, fs: f }; y += hOf(a, f) + f * 0.8; return r; });
}
/* stacked list of label positions inside a column */
function listPositions(n, x, y0, w, gap, bottom){
  n = Math.max(1, n); gap = gap || 18; bottom = bottom || 640;
  const avail = bottom - y0;
  const rowH = Math.min(110, Math.max(34, (avail - (n - 1) * gap) / n));
  const out = [];
  for (let i = 0; i < n; i++) out.push({ x, y: y0 + i * (rowH + gap), w, h: rowH });
  return out;
}
/* a balanced grid of image zones for the gallery layout */
function galleryZones(n, H = 500){
  n = Math.max(1, Math.min(n, 6));
  const x0 = 80, y0 = 150, W = 1120, gap = 18;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const w = (W - (cols - 1) * gap) / cols, h = (H - (rows - 1) * gap) / rows;
  const z = [];
  for (let i = 0; i < n; i++) z.push({ x: x0 + (i % cols) * (w + gap), y: y0 + Math.floor(i / cols) * (h + gap), w, h });
  return z;
}

/* The set of layouts offered per slide type, with tiny schematic icons. */
const LAYOUTS = {
  content: [
    { key: 'annotated',  label: 'Annotated figure',  needs: 'image' },
    { key: 'scene',      label: 'Scene (cut-outs)',  needs: 'image' },
    { key: 'profile',    label: 'Group profile',     needs: 'image' },
    { key: 'cinematic',  label: 'Cinematic',        needs: 'image' },
    { key: 'cards',      label: 'Annotated cards',   needs: 'image' },
    { key: 'figureRight',label: 'Figure right' },
    { key: 'notes',      label: 'Board notes (fill-in)' },
    { key: 'figureLeft', label: 'Figure left' },
    { key: 'spotlight',  label: 'Spotlight' },
    { key: 'bandTop',    label: 'Image band', retired: true },
    { key: 'panels',     label: 'Numbered panels', retired: true },
    { key: 'comparison', label: 'Two columns', retired: true },
    { key: 'table',      label: 'Table', retired: true },
    { key: 'timeline',   label: 'Timeline', retired: true },
    { key: 'statement',  label: 'Statement' },
    { key: 'quote',      label: 'Quote' },
    { key: 'gallery',    label: 'Gallery', retired: true },
    { key: 'figureGrid', label: 'Figure grid' },
  ],
  title:    [{ key: 'titleLeft', label: 'Left' }, { key: 'titleCenter', label: 'Centered' }],
  section:  [{ key: 'sectionLeft', label: 'Left' }, { key: 'sectionCenter', label: 'Centered' }],
  roadmap:  [{ key: 'roadmapAuto', label: 'Auto' }],
  takeaway: [{ key: 'takeawayCenter', label: 'Centered' }, { key: 'takeawayQuote', label: 'Quote' }],
};

function effContentLayout(slide){
  const valid = LAYOUTS.content.map(l => l.key);
  if (slide.layout && valid.includes(slide.layout)) return slide.layout;
  // annotated figure is the go-to for image-first slides; plain text slides fall back to panels
  return (slide.images.length || slide.figure) ? 'annotated' : 'notes';
}

/* Pick a headline font size (between minFs and maxFs) that keeps `text`
   on one line within width `w`, so titles don't wrap onto a second line.
   Shrinks smoothly from maxFs toward minFs as the text gets longer, using
   a rough average-character-width estimate for bold headline text. */
function fitHeadlineFS(text, w, maxFs, minFs){
  minFs = minFs || Math.round(maxFs * 0.6);
  const CHAR_W = 0.5; // average glyph width as a fraction of font size
  const len = (text || '').length || 1;
  const maxChars = w / (maxFs * CHAR_W);
  if (len <= maxChars) return maxFs;
  const minChars = w / (minFs * CHAR_W);
  if (len >= minChars) return minFs;
  const t = (len - maxChars) / (minChars - maxChars);
  return Math.round(maxFs - t * (maxFs - minFs));
}

/* ---------- Scene layout helpers ----------
   A "scene" floats several subjects (usually cut-out organisms) across the
   background, each with a plain label beside it, a headline top-left and a
   big open bottom line — the way hand-built biology decks are made. */

/* staggered, organic spots for n subjects (one row up to 3, else two rows) */
function sceneZones(n, hasCallout, top = 150){
  n = clamp(n || 1, 1, 8);
  const bottom = hasCallout ? 572 : 648, left = 60, right = 1220, labelH = 44;
  const rows = n <= 3 ? 1 : 2;
  const perRow = rows === 1 ? [n] : [Math.ceil(n / 2), Math.floor(n / 2)];
  const rowH = (bottom - top) / rows;
  const zones = [];
  const maxJ = rows === 1 ? 36 : 18;       // alternate spots sit a little lower, like hand placement
  perRow.forEach((k, r) => {
    const cw = (right - left) / k;
    const shift = r === 1 && k < perRow[0] ? cw * 0.5 * (perRow[0] - k) / perRow[0] : 0;
    for (let c = 0; c < k; c++){
      const jitter = (c + r) % 2 ? maxJ : 0;
      const x = left + shift + c * cw + 14;
      const y = top + r * rowH + 4 + jitter;
      const h = Math.max(90, rowH - labelH - 14 - maxJ);
      zones.push({ x: Math.round(x), y: Math.round(y), w: Math.round(cw - 28), h: Math.round(h) });
    }
  });
  return zones;
}
/* a slide's scene spots: start lower when roots / pronunciation sit under the headline */
function sceneZonesFor(slide){
  const n = Math.max(slide.annotations.length, slide.images.length, 1);
  return sceneZones(n, !!slide.callout, (slide.roots || slide.say) ? 184 : 150);
}
/* ---------- Group profile layout ----------
   A taxon/group slide: one big framed photo of a representative member on the
   left, and 2-3 oval insets down the right (habitats, extremes, close-ups), each
   labelled beneath, with the species count / ecological role as the bottom line. */
function profileZones(slide){
  const top = (slide.roots || slide.say) ? 184 : 150;
  const bottom = slide.callout ? 580 : 650;
  const n = clamp(slide.annotations.length || 1, 1, 3);
  const gap = 14, colX = 856, colW = 350;
  // labels sit inside the ovals (as hand-built slides do), so the ovals get the whole column
  const h = Math.round((bottom - top - (n - 1) * gap) / n);
  const w = Math.min(colW, Math.round(h * 1.6));
  const insets = Array.from({ length: n }, (_, k) => ({ x: Math.round(colX + (colW - w) / 2), y: Math.round(top + k * (h + gap)), w, h }));
  return { main: { x: 84, y: top, w: 730, h: bottom - top }, insets };
}
function profileMain(slide){
  return slide.images.find(im => im.main)
    || slide.images.find(im => !slide.annotations.some(a => a.img === im.id)) || null;
}
function isFillLayout(s){
  if (s.type !== 'content') return false;
  const lay = effContentLayout(s);
  return lay === 'scene' || lay === 'profile' || lay === 'figureGrid';
}
/* the image a label sits beside, on scene / profile slides */
function labelAnchor(slide, a, i){
  if (effContentLayout(slide) === 'profile') return (a.img && slide.images.find(im => im.id === a.img)) || null;
  return sceneAnchor(slide, a, i);
}

/* the image a scene label belongs to: its linked image, else the image in the same position */
function sceneAnchor(slide, a, i){
  if (a.img){
    const im = slide.images.find(x => x.id === a.img);
    if (im) return im;
  }
  const im = slide.images[i];
  return im && !slide.annotations.some(o => o !== a && o.img === im.id) ? im : null;
}
/* the big open bottom line: shrink as the sentence grows so it stays on ~2 lines */
function openBottomFs(text){
  const n = (text || '').length;
  return n > 80 ? 28 : n > 55 ? 32 : 38;
}
/* label/bottom-line styling: per-item override, else the deck default, else the layout's natural style */
function effLabelStyle(slide, deck, a){
  if (a && a.chip === 'plain') return 'plain';
  if (a && (a.chip === 'light' || a.chip === 'dark')) return 'chip';
  if (deck && deck.labelStyle) return deck.labelStyle;
  return ['scene', 'profile'].includes(effContentLayout(slide)) ? 'plain' : 'chip';
}
function effBottomStyle(slide, deck){
  const c = slide.boxes && slide.boxes.callout;
  if (c && c.chip === 'plain') return 'open';
  if (c && (c.chip === 'light' || c.chip === 'dark')) return 'banner';
  if (deck && deck.bottomStyle) return deck.bottomStyle;
  return ['scene', 'profile'].includes(effContentLayout(slide)) ? 'open' : 'banner';
}

/* Geometry for a content slide under its chosen layout. Consumed by both the
   DOM renderer and the PPTX exporter so every layout looks the same everywhere. */
const PICTURE_FIRST = ['annotated', 'cards', 'cinematic', 'spotlight'];
function contentLayout(slide, { withImage = false } = {}){
  const n = slide.annotations.length;
  let lay = effContentLayout(slide);
  // no picture yet: lay it out as text beside a picture spot (withImage: the layout
  // the slide will have once its picture arrives, for placing that picture)
  if (!slide.images.length && !withImage && PICTURE_FIRST.includes(lay)) lay = 'figureRight';
  const head = slide.headline || 'Slide headline';
  const out = { lay, annStyle: 'label', anns: [], headline: { x: 80, y: 64, w: 1120, fs: fitHeadlineFS(head, 1120, 40, 24) },
                callout: null, figZones: [{ ...FIGZONE }], wantFigure: true, connectors: false,
                bigQuote: false, annDetail: true };

  if (lay === 'cinematic'){
    // one photo runs edge-to-edge; headline + a few short points sit low-left over a scrim
    out.fullBleed = true; out.scrim = true;
    out.figZones = [{ x: 0, y: 0, w: 1280, h: 720 }];
    // headline, then up to 3 points as plain lines, then the bottom line
    const hfs = fitHeadlineFS(head, 1040, 54, 34);
    const pts = slide.annotations.slice(0, 3);
    const ptsTop = pts.length ? 430 : 520;
    out.headline = { x: 80, y: Math.round(ptsTop - hfs * 1.2 - 12), w: 1040, fs: hfs };
    out.annStyle = 'list'; out.annDetail = false; out.board = true;
    out.anns = stackLines(pts, 80, ptsTop, 960, slide.callout ? 590 : 650, 26, 20);
    if (slide.callout) out.callout = { x: 80, y: 612, w: 1040, fs: 23 };
  } else if (lay === 'panels'){
    out.wantFigure = false; out.annStyle = 'panel';
    out.anns = fitPanels(slide, panelGrid(n, !!slide.callout));
    if (slide.callout){
      const maxY = out.anns.length ? Math.max(...out.anns.map(r => r.y + r.h)) : 600;
      out.callout = { x: 80, y: Math.min(maxY + 24, 632), w: 1120, fs: 22 };
    }
  } else if (lay === 'annotated'){
    // filled "chip" labels stacked in two columns beside the figure, showing
    // each point's full text (sized to fit, no clipping); the slide's one big
    // takeaway — the CALLOUT if there is one, else the last point — becomes a
    // wide banner across the bottom instead of competing with the other chips.
    // Image-dominant: a large central figure with wide dark caption chips
    // overlaying its left/right edges (the chips carry their own fill so they
    // stay legible on the photo). No connector lines — labels read by proximity,
    // matching how these decks are actually built by hand. The slide's one big
    // takeaway (CALLOUT, else the last point) becomes the wide bottom banner.
    out.annStyle = 'label'; out.connectors = false; out.annDetail = false;
    out.headline = { x: 80, y: 60, w: 900, fs: fitHeadlineFS(head, 900, 40, 24) };
    const chipW = 400;
    out.figZones = [{ x: 290, y: 150, w: 700, h: 452 }];
    const pts = slide.annotations;
    const bannerIdx = (!slide.callout && pts.length > 1) ? pts.length - 1 : -1;
    const chipPts = pts.filter((a, i) => i !== bannerIdx);
    const colTop = 168, colBottom = 588, gap = 16;
    // largest chip font (down to a 20px floor) whose two-column stack fits
    let fs = 24;
    for (; fs >= 20; fs -= 2){
      const colY = [colTop, colTop];
      for (const a of chipPts){
        const col = colY[0] <= colY[1] ? 0 : 1;
        colY[col] += chipBoxH(annDisplayText(a), chipAutoW(annDisplayText(a), fs, chipW) - 36, fs, 12) + gap;
      }
      if (Math.max(colY[0], colY[1]) - gap <= colBottom) break;
    }
    const colY = [colTop, colTop], colX = [64, 1216 - chipW];
    out.anns = pts.map((a, i) => {
      if (i === bannerIdx) return { x: 80, y: 600, w: 1120, fs: 24, banner: true };
      const col = colY[0] <= colY[1] ? 0 : 1;
      const pos = { x: colX[col], y: colY[col], w: chipW, fs };
      colY[col] += chipBoxH(annDisplayText(a), chipAutoW(annDisplayText(a), fs, chipW) - 36, fs, 12) + gap;
      return pos;
    });
    if (slide.callout) out.callout = { x: 80, y: 600, w: 1120, fs: 24, banner: true };
  } else if (lay === 'scene'){
    // subjects scattered across the slide; each label sits under (or above) its own image
    out.annStyle = 'label'; out.annDetail = false; out.scene = true;
    out.headline = { x: 64, y: 52, w: 1060, fs: fitHeadlineFS(head, 1060, 52, 32) };
    const hasC = !!slide.callout;
    out.figZones = sceneZonesFor(slide);
    const bottomLimit = hasC ? 592 : 668;
    out.anns = slide.annotations.map((a, i) => {
      const im = sceneAnchor(slide, a, i);
      const box = im ? { x: im.x, y: im.y, w: im.w, h: im.h } : out.figZones[i % out.figZones.length];
      const w = Math.round(Math.max(220, Math.min(440, box.w + 60)));
      let y = box.y + box.h + 6;
      if (y + 40 > bottomLimit) y = Math.max(132, box.y - 46);   // no room below → label above
      const x = clamp(Math.round(box.x + box.w / 2 - w / 2), 28, 1252 - w);
      return { x, y: Math.round(y), w, fs: 28, align: 'center' };
    });
    if (hasC) out.callout = { x: 80, y: 600, w: 1120, fs: openBottomFs(slide.callout), banner: true };
  } else if (lay === 'profile'){
    // big framed main photo left; oval insets down the right, each labelled beneath
    out.annStyle = 'label'; out.annDetail = false; out.profile = true;
    out.headline = { x: 64, y: 48, w: 1150, fs: fitHeadlineFS(head, 1150, 50, 30) };
    const z = profileZones(slide);
    out.figZones = [z.main, ...z.insets];
    out.anns = slide.annotations.map((a, i) => {
      const im = labelAnchor(slide, a, i);
      const box = im ? { x: im.x, y: im.y, w: im.w, h: im.h } : z.insets[i % z.insets.length];
      return { x: Math.round(box.x - 10), y: Math.round(box.y + box.h / 2 - 16), w: Math.round(box.w + 20), fs: 26, align: 'center' };
    });
    if (slide.callout) out.callout = { x: 80, y: 600, w: 1120, fs: openBottomFs(slide.callout), banner: true };
  } else if (lay === 'cards'){
    // each point is its own bordered, draggable/resizable card around the figure
    out.annStyle = 'card'; out.connectors = true;
    out.headline = { x: 80, y: 60, w: 1120, fs: fitHeadlineFS(head, 1120, 40, 24) };
    out.figZones = [{ x: 380, y: 160, w: 520, h: slide.callout ? 420 : 470 }];
    const slots = [{ x: 64, y: 180 }, { x: 928, y: 180 }, { x: 64, y: 350 }, { x: 928, y: 350 }, { x: 64, y: 500 }, { x: 928, y: 500 }];
    out.anns = slide.annotations.slice(0, 6).map((a, i) => ({ x: slots[i].x, y: slots[i].y, w: ANN_W, fs: 21 }));
    if (slide.callout) out.callout = { x: 80, y: 612, w: 1120, fs: fillLen(slide.callout) > 70 ? 24 : 28, board: true };
  } else if (lay === 'notes'){
    // board notes, for fill-in decks: each point a full, large line with room to
    // write; a drawing or photo framed on the right; the closing line along the bottom
    out.annStyle = 'list'; out.annDetail = false; out.board = true;
    const fig = slide.images.length > 0 || !!(slide.figure && slide.figure.trim());
    // every point an annotation: the figure takes about two-thirds of the slide,
    // the writing space sits beside it (room to draw arrows onto the image)
    const allAnnot = n > 0 && slide.annotations.every(isAnnotationPoint);
    out.annotSide = allAnnot;
    const W = allAnnot ? 330 : fig ? 660 : 1120;
    out.wantFigure = fig || allAnnot;
    out.figZones = allAnnot ? [{ x: 64, y: 160, w: 790, h: slide.callout ? 410 : 480 }]
      : [{ x: 780, y: 168, w: 420, h: slide.callout ? 392 : 460 }];
    out.headline = { x: 80, y: 60, w: 1120, fs: fitHeadlineFS(head, 1120, 42, 28) };
    const top = (slide.roots || slide.say) ? 212 : 172, bottom = slide.callout ? 566 : 650;
    const hOf = (a, fs) => Math.max(1, Math.ceil(fillLen(annDisplayText(a)) / Math.floor((W - 24) / (fs * 0.58)))) * fs * 1.6;
    let fs = 34;
    for (; fs > 20; fs -= 2){
      const tot = slide.annotations.reduce((t, a) => t + hOf(a, fs), 0) + Math.max(0, n - 1) * fs * 0.8;
      if (top + tot <= bottom) break;
    }
    let y = top;
    const ax = allAnnot ? 890 : 80;
    out.anns = slide.annotations.map(a => { const r = { x: ax, y: Math.round(y), w: W, fs }; y += hOf(a, fs) + fs * 0.8; return r; });
    if (slide.callout){
      const cfs = fillLen(slide.callout) > 70 ? 24 : 28;
      out.callout = { x: 80, y: 590, w: 1120, fs: cfs, board: true };
    }
  } else if (lay === 'figureLeft' || lay === 'figureRight'){
    const imgLeft = lay === 'figureLeft';
    // headline across the top; picture on one side, the points as plain lines on the other;
    // the bottom line runs the full width underneath
    out.figZones = [{ x: imgLeft ? 80 : 680, y: 160, w: 520, h: slide.callout ? 410 : 480 }];
    const tx = imgLeft ? 640 : 80;
    out.headline = { x: 80, y: 60, w: 1120, fs: fitHeadlineFS(head, 1120, 40, 24) };
    out.annStyle = 'list'; out.annDetail = false; out.board = true;
    out.anns = stackLines(slide.annotations, tx, 176, 560, slide.callout ? 566 : 650, 30, 20);
    if (slide.callout) out.callout = { x: 80, y: 600, w: 1120, fs: fillLen(slide.callout) > 70 ? 24 : 28, board: true };
  } else if (lay === 'spotlight'){
    // headline across the top; a large picture on the left; up to 3 big points beside it
    out.figZones = [{ x: 80, y: 160, w: 640, h: slide.callout ? 420 : 480 }];
    out.headline = { x: 80, y: 60, w: 1120, fs: fitHeadlineFS(head, 1120, 40, 24) };
    out.annStyle = 'list'; out.annDetail = false; out.board = true;
    out.anns = stackLines(slide.annotations.slice(0, 3), 760, 176, 440, slide.callout ? 570 : 650, 30, 20);
    if (slide.callout) out.callout = { x: 80, y: 600, w: 1120, fs: fillLen(slide.callout) > 70 ? 24 : 28, board: true };
  } else if (lay === 'bandTop'){
    out.figZones = [{ x: 80, y: 150, w: 1120, h: 286 }];
    out.headline = { x: 80, y: 56, w: 1120, fs: fitHeadlineFS(head, 1120, 40, 24) };
    out.annStyle = 'panel';
    const cols = Math.min(Math.max(n, 1), 4), gap = 18, w = (1120 - (cols - 1) * gap) / cols;
    out.anns = slide.annotations.map((a, i) => ({ x: 80 + (i % cols) * (w + gap),
      y: 460 + Math.floor(i / cols) * 160, w, h: 150 }));
  } else if (lay === 'comparison'){
    out.wantFigure = false; out.annStyle = 'panel';
    out.headline = { x: 80, y: 64, w: 1120, fs: fitHeadlineFS(head, 1120, 40, 24) };
    const half = Math.ceil(n / 2), gap = 20, w = 540;
    const rowsPer = Math.max(1, half), h = Math.min(150, (470 - (rowsPer - 1) * 14) / rowsPer);
    out.anns = slide.annotations.map((a, i) => {
      const col = i < half ? 0 : 1, row = i < half ? i : i - half;
      return { x: 80 + col * (w + gap), y: 168 + row * (h + 14), w, h };
    });
    out.anns = fitPanels(slide, out.anns);
    if (slide.callout){
      const maxY = out.anns.length ? Math.max(...out.anns.map(r => r.y + r.h)) : 600;
      out.callout = { x: 80, y: Math.min(maxY + 24, 632), w: 1120, fs: 22 };
    }
  } else if (lay === 'table'){
    // a rows-and-columns table: each point becomes a row with a bold term cell
    // (the short label) and a detail cell (the full text)
    out.wantFigure = false; out.annStyle = 'table';
    out.headline = { x: 80, y: 60, w: 1120, fs: fitHeadlineFS(head, 1120, 40, 24) };
    if (slide.callout) out.callout = { x: 80, y: 640, w: 1120, fs: 22 };
  } else if (lay === 'timeline'){
    out.wantFigure = false; out.annStyle = 'step';
    out.headline = { x: 80, y: 60, w: 1120, fs: fitHeadlineFS(head, 1120, 40, 24) };
    out.timelineGeom = roadmapGeom(n);
  } else if (lay === 'statement' && n >= 3){
    // a list of main points / objectives: big numbered full-width lines, no bullets
    out.wantFigure = false; out.annStyle = 'list'; out.annDetail = false; out.board = true; out.numbered = true;
    out.headline = { x: 80, y: 60, w: 1120, fs: fitHeadlineFS(head, 1120, 42, 28) };
    const top = 176, bottom = slide.callout ? 572 : 650, W = 1060;
    const hOf = (a, f) => Math.max(1, Math.ceil(fillLen(stripLeadNum(annDisplayText(a))) / Math.floor((W - 70) / (f * 0.58)))) * f * 1.5;
    let f = 36;
    for (; f > 20; f -= 2){
      const tot = slide.annotations.reduce((t, a) => t + hOf(a, f), 0) + (n - 1) * f * 0.75;
      if (top + tot <= bottom) break;
    }
    let y = top;
    out.anns = slide.annotations.map(a => { const r = { x: 100, y: Math.round(y), w: W, fs: f }; y += hOf(a, f) + f * 0.75; return r; });
    if (slide.callout) out.callout = { x: 80, y: 596, w: 1120, fs: fillLen(slide.callout) > 70 ? 24 : 28, board: true };
  } else if (lay === 'statement'){
    out.wantFigure = false; out.annStyle = 'list'; out.annDetail = false; out.board = true;
    out.headline = { x: 96, y: 150, w: 760, fs: fitHeadlineFS(head, 760, 52, 32) };
    const bottom = slide.callout ? 568 : 632;
    out.anns = listPositions(Math.min(n, 6), 96, 332, 900, 18, bottom).map(r => ({ ...r, fs: 28 }));
    if (slide.callout) out.callout = { x: 96, y: 590, w: 1000, fs: 24 };
  } else if (lay === 'quote'){
    out.wantFigure = false; out.annStyle = 'none'; out.bigQuote = true;
    out.headline = { x: 150, y: 470, w: 980, fs: 22 };  // used as attribution line
  } else if (lay === 'gallery'){
    out.annStyle = 'none';
    out.headline = { x: 80, y: 52, w: 1120, fs: fitHeadlineFS(head, 1120, 40, 24) };
    out.galleryZones = galleryZones(Math.max(slide.images.length, 1));
    out.figZones = out.galleryZones;
  } else if (lay === 'figureGrid'){
    // a multi-figure "scene": several photos side by side, each with its own
    // caption label overlaid at the bottom — for comparing specimens, stages, etc.
    out.annStyle = 'caption';
    out.headline = { x: 80, y: 52, w: 1120, fs: fitHeadlineFS(head, 1120, 40, 24) };
    const m = Math.max(slide.images.length, slide.annotations.length, 1);
    out.galleryZones = galleryZones(m, slide.callout ? 430 : 500);
    out.figZones = out.galleryZones;
    // each caption sits on the bottom edge of its own photo (or of its cell until a photo arrives)
    out.anns = slide.annotations.map((a, i) => {
      const im = a.img && slide.images.find(x => x.id === a.img);
      const r = im || out.galleryZones[i % out.galleryZones.length];
      return { x: r.x + 10, y: r.y + r.h - 54, w: r.w - 20, fs: 19 };
    });
    if (slide.callout) out.callout = { x: 80, y: 600, w: 1120, fs: fillLen(slide.callout) > 70 ? 24 : 28, board: true };
  }
  // pronunciation / roots under the headline: keep the content clear of them
  if ((slide.roots || slide.say) && out.headline && !['cinematic', 'scene', 'profile', 'quote'].includes(lay) && !out.bigQuote){
    const hb = out.headline;
    const headerBottom = hb.y + hb.fs * 1.2 + (slide.say ? 30 : 0) + (slide.roots ? 24 : 0) + 14;
    const tops = [...(out.anns || []).map(r => r.y), ...(out.wantFigure ? (out.figZones || []).map(z => z.y) : [])].filter(y => y > hb.y);
    const minTop = tops.length ? Math.min(...tops) : headerBottom;
    const d = Math.round(headerBottom - minTop);
    if (d > 0){
      out.anns = (out.anns || []).map(r => r.y > hb.y ? { ...r, y: r.y + d } : r);
      if (out.figZones) out.figZones = out.figZones.map(z => z.y > hb.y ? { ...z, y: z.y + d, h: Math.max(120, z.h - d) } : z);
      if (out.galleryZones) out.galleryZones = out.figZones;
      if (out.callout && !out.callout.banner) out.callout = { ...out.callout, y: Math.min(out.callout.y + d, 640) };
    }
  }
  // a bottom line with a blank in it needs to be big enough to write on
  if (out.callout && !out.callout.banner && !out.callout.board && hasFill(slide.callout) && lay !== 'cinematic')
    out.callout = { x: 80, y: Math.min(out.callout.y, 612), w: 1120, fs: 24, board: true };
  return out;
}

function roadmapGeom(n, split = false){
  if (n <= 1) return { horizontal: true, stops: [{ cx: 640, cy: 410 }] };
  if (n <= 5){
    const x0 = 170, x1 = 1110, cy = 410;
    return { horizontal: true,
      stops: Array.from({ length: n }, (_, i) => ({ cx: x0 + i * ((x1 - x0) / (n - 1)), cy })) };
  }
  if (split){
    // roadmap with 6+ stops: two columns, so nothing runs off the bottom
    const per = Math.ceil(n / 2), y0 = 215, step = Math.min(135, 400 / Math.max(1, per - 1));
    return { horizontal: false, twoCol: true,
      stops: Array.from({ length: n }, (_, i) => { const col = i < per ? 0 : 1, row = col ? i - per : i;
        return { cx: col ? 690 : 150, cy: y0 + row * step, col }; }) };
  }
  const y0 = 185, y1 = 655, x = 185;
  return { horizontal: false,
    stops: Array.from({ length: n }, (_, i) => ({ cx: x, cy: y0 + i * ((y1 - y0) / (n - 1)) })) };
}

/* ================= slide renderer ================= */

let editorFillView = 'presenter';
/* which version of a fill-in slide to draw: 'presenter' (fill-ins in gold),
   'projector' (blanks) or 'full' (plain text) */
/* ---- text over a background photo ----
   A blurred photo is often mid-toned, where neither dark nor light text reads. The photo is
   measured once (bg.tone: a few hundred sample colours) and faded toward warm white (light
   slides) or the theme's dark colour (dark slides) by just enough for the text to be clear.
   deck.photoText: 'match' (each slide's own theme, the default) | 'dark' text | 'light' text |
   'off' (photo untouched). deck.photoFade: 0-0.95 set by hand, or null for automatic. */
const srgbLin = v => (v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
const relLum = (r, g, b) => 0.2126 * srgbLin(r) + 0.7152 * srgbLin(g) + 0.0722 * srgbLin(b);
const hexRGB = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const photoSat = a => (1 + a * 1.1).toFixed(2);   // more fade, more colour: keeps the photo alive underneath
const photoToned = deck => deck.photoText !== 'off';
const veilColor = (pal, dark) => dark ? pal.darkSolid : WARM_WHITE;
function photoFade(deck, pal, dark, sharp){
  if (deck.photoFade != null) return deck.photoFade;
  const bg = deck.background, tone = bg && bg.tone;
  if (!tone || !tone.length) return 0.6;
  // a sharp opening slide carries mostly large type, so it keeps more of its photo
  const goal = dark ? (sharp ? 0.17 : 0.11) : (sharp ? 0.38 : 0.45);
  const v = hexRGB(veilColor(pal, dark)), n = tone.length / 3;
  for (let a = 0; a < 0.92; a += 0.02){
    let bad = 0;
    for (let i = 0; i < tone.length; i += 3){
      const L = relLum(tone[i] * (1 - a) + v[0] * a, tone[i + 1] * (1 - a) + v[1] * a, tone[i + 2] * (1 - a) + v[2] * a);
      if (dark ? L > goal : L < goal) bad++;
    }
    if (bad <= n * 0.05) return +a.toFixed(2);
  }
  return 0.92;
}
function loadForPixels(src){
  return new Promise((ok, no) => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => ok(img); img.onerror = no; img.src = src;
  });
}
async function measurePhoto(src){
  const img = await loadForPixels(src), cv = document.createElement('canvas');
  cv.width = 24; cv.height = 14;
  const x = cv.getContext('2d'); x.drawImage(img, 0, 0, 24, 14);
  const d = x.getImageData(0, 0, 24, 14).data, out = [];
  for (let i = 0; i < d.length; i += 4) out.push(d[i], d[i + 1], d[i + 2]);
  return out;
}
/* is a see-through picture a chart or line drawing (a few flat colours, dark lines) rather than
   a cut-out photo? Those need something plain behind them to read. */
async function looksLikeGraphic(src){
  const img = await loadForPixels(src), k = Math.min(1, 480 / Math.max(img.naturalWidth || 480, 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 480) * k)), h = Math.max(1, Math.round((img.naturalHeight || 300) * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  // no smoothing, so drawn areas keep their exact colours while photos stay grainy
  const x = cv.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(img, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, bins = new Map();
  let solid = 0, inky = 0;
  for (let i = 0; i < d.length; i += 4){
    if (d[i + 3] < 235) continue;
    solid++;
    const L = relLum(d[i], d[i + 1], d[i + 2]);
    if (L < 0.18) inky++;
    const b = d[i] << 16 | d[i + 1] << 8 | d[i + 2];
    bins.set(b, (bins.get(b) || 0) + 1);
  }
  if (!solid || solid > w * h * 0.97) return false;
  const top = [...bins.values()].sort((a, b) => b - a).slice(0, 8).reduce((a, b) => a + b, 0) / solid;
  if (typeof window !== 'undefined' && window.LF_DEBUG) console.log('graphic?', top.toFixed(2), (inky / solid).toFixed(2));
  return top > 0.5 && inky / solid > 0.02;
}
/* 'soft' (a feathered light patch), 'paper' (a plain light sheet, on dark slides) or null.
   im.backing true/false is the teacher's own choice from the toolbar. */
function imageBacking(im, dark, hasPhoto){
  if (!im.cutout || im.backing === false) return null;
  if (im.backing === true || (im.graphic && (hasPhoto || dark))) return dark ? 'paper' : 'soft';
  return null;
}
/* measure whatever this deck hasn't had measured yet, then redraw once */
const _measured = new Set();
async function measureDeckPictures(deck){
  if (!deck || !deck.slides) return false;
  let changed = false;
  const key = src => src.length + src.slice(0, 80) + src.slice(-40);
  const bg = deck.background;
  if (bg && bg.src && !bg.tone && !_measured.has(key(bg.src))){
    _measured.add(key(bg.src));
    try { bg.tone = await measurePhoto(bg.src); changed = true; } catch (e) {}
  }
  for (const s of deck.slides) for (const im of s.images || []){
    const src = im.cutSrc || im.src;
    if (!im.cutout || im.graphic !== undefined || !src || _measured.has(im.id + key(src))) continue;
    _measured.add(im.id + key(src));
    try { im.graphic = await looksLikeGraphic(src); changed = changed || im.graphic; } catch (e) {}
  }
  return changed;
}
/* one text colour for the whole presentation; 'match' gives every slide its own theme back */
function setPhotoText(deck, mode){
  const pal = palette(deck), pairs = [[pal.accentInk || pal.accent, pal.accent], ['#1f2d3a', '#e9f1f8'], ['#17252f', '#edf3f9']];
  deck.photoText = mode === 'match' ? null : mode;
  for (const s of deck.slides){
    const was = isDark(s);
    if (mode === 'dark' || mode === 'light'){
      if (s.themeWas === undefined) s.themeWas = s.theme || null;
      s.theme = mode === 'dark' ? 'light' : 'dark';
    } else if (s.themeWas !== undefined){ s.theme = s.themeWas; delete s.themeWas; }
    const now = isDark(s);
    if (was === now) continue;
    // labels and drawn lines that took the theme's own colours follow it
    for (const o of [...(s.texts || []).filter(t => !t.bg), ...(s.marks || []), ...(s.rings || []), ...(s.arrows || [])]){
      const ox = o.x != null ? o.x + (o.w || 0) / 2 : (o.x1 + o.x2) / 2, oy = o.y != null ? o.y + (o.h || 0) / 2 : (o.y1 + o.y2) / 2;
      if (s.images.some(m => m.graphic && ox > m.x - 16 && ox < m.x + m.w + 16 && oy > m.y - 16 && oy < m.y + m.h + 16)) continue;   // drawn on a graphic's own light backing
      const p = o.color && pairs.find(p => p[was ? 1 : 0].toLowerCase() === String(o.color).toLowerCase());
      if (p) o.color = p[now ? 1 : 0];
    }
  }
}
/* the photo with its fade baked in, for PowerPoint */
async function tonedPhotoURL(src, color, a){
  try {
    const img = await loadForPixels(src), cv = document.createElement('canvas');
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const x = cv.getContext('2d');
    x.filter = `saturate(${photoSat(a)})`; x.drawImage(img, 0, 0); x.filter = 'none';
    x.globalAlpha = a; x.fillStyle = color; x.fillRect(0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.88);
  } catch (e) { return src; }
}
/* a light patch with feathered edges, as a picture (PowerPoint has no soft-edged box here) */
function softPatchURL(w, h, pad){
  const cv = document.createElement('canvas'); cv.width = Math.round(w + pad * 2); cv.height = Math.round(h + pad * 2);
  const x = cv.getContext('2d');
  x.filter = `blur(${Math.round(pad * 0.42)}px)`; x.fillStyle = 'rgba(250,248,243,.88)';
  x.fillRect(pad * 0.75, pad * 0.75, cv.width - pad * 1.5, cv.height - pad * 1.5);
  return cv.toDataURL('image/png');
}
function fillViewFor(deck, opts = {}){
  if (opts.fillView) return opts.fillView;
  if (deck.fillView) return deck.fillView;
  return deck.fillIn ? editorFillView : 'full';
}
/* the projector look (plain light or dark, no photo) — for the projector view,
   and for the presenter view when it's set to match */
function fillThemeOf(deck, fv){
  if (!deck.fillIn) return null;
  const proj = fv === 'projector' || (fv === 'presenter' && deck.presenterStyle === 'projector');
  return proj ? { dark: !deck.look && deck.projectorTheme === 'dark' } : null;
}
function renderSlide(slide, deck, opts = {}){
  textScale = deck.textScale || 1;
  const pal = palette(deck);
  const fv = fillViewFor(deck, opts);
  const fth = fillThemeOf(deck, fv);
  const poster = !!deck.look, dark = poster ? false : fth ? fth.dark : isDark(slide);
  const accLine = dark ? pal.accent : pal.accentInk;
  // a slide can opt out of the deck's HD background (clean, write-over slides)
  const slideIdx = opts.index != null ? opts.index : deck.slides.indexOf(slide);
  // "photo on the first slide only": every later slide drops the photo for a plain warm-white (or theme-dark) ground
  const bgOff = deck.bgFirstOnly && slideIdx > 0;
  const bg = (slide.noBg || fth || bgOff || poster) ? null : deck.background;
  // an explicit Dark/Light theme choice overrides the photo's auto-detected
  // brightness, so the Theme dropdown visibly controls text treatment over a
  // background (and lets you correct a mis-classified photo)
  const toned = !!(bg && bg.src && photoToned(deck));
  const bgIsDark = toned ? dark : slide.theme === 'dark' ? true : slide.theme === 'light' ? false : (bg && bg.dark);
  const bgCls = (bg && bg.src) ? ' has-bg ' + (bgIsDark ? 'bg-dark' : 'bg-light') + (toned ? ' bg-toned' : '') : '';
  const cine = slide.type === 'content' && slide.images.length && effContentLayout(slide) === 'cinematic';
  const root = el('div', 'slide ' + (dark ? 'dark' : 'light') + bgCls + (cine ? ' cine' : '') + (deck.frame && !poster ? ' framed' : '') + (poster ? ' poster' : ''));
  root.dataset.type = slide.type;
  root.classList.add('fv-' + fv);
  if (fth) root.classList.add('fv-projlook');
  root.dataset.fv = fv;
  root.style.background = (slide.noBg || fth) && !dark ? '#ffffff' : (fth ? pal.darkSolid || pal.darkBg
    : (dark ? pal.darkBg : bgOff ? WARM_WHITE : pal.lightBg));
  root.style.setProperty('--lf-accent', cine ? pal.accent : accLine);

  if (bg && bg.src){
    // the photo, then just enough of a fade for the text to read (see photoFade)
    const img = el('img', 'lf-bg');
    img.src = bg.src; img.alt = '';
    const blurPx = ((deck.bgSharpFirst || deck.bgFirstOnly) && slideIdx === 0) ? 0 : (bg.blur || 0);
    const fade = toned ? photoFade(deck, pal, dark, !blurPx && slideIdx === 0) : 0;
    img.style.filter = `blur(${blurPx}px)` + (toned ? ` saturate(${photoSat(fade)})` : '');
    root.appendChild(img);
    if (toned) root.appendChild(el('div', 'lf-bgscrim', `background:${hexA(veilColor(pal, dark), fade)};`));
  }

  if (poster){
    root.dataset.look = (slide.look && slide.look.kind) || '';
    root.style.background = POSTER_PAPER;
    for (const q of (slide.look && slide.look.panels) || [])
      root.appendChild(el('div', 'lf-lookpanel', `position:absolute;left:${q.x}px;top:${q.y}px;width:${q.w}px;height:${q.h}px;z-index:1;background:${q.paper ? POSTER_PAPER : pal.accent};`));
  } else root.appendChild(motifSVG(pal, dark));

  switch (slide.type){
    case 'title':    renderTitle(root, slide, deck, pal, dark, opts); break;
    case 'roadmap':  renderRoadmap(root, slide, deck, pal, dark, opts); break;
    case 'section':  renderSection(root, slide, deck, pal, dark, opts); break;
    case 'takeaway': renderTakeaway(root, slide, deck, pal, dark, opts); break;
    default:         renderContent(root, slide, deck, pal, dark, opts); break;
  }

  renderImages(root, slide, opts);
  if (slide.arr) renderArrDecor(root, slide, pal, dark);
  if (cine) root.appendChild(el('div', 'lf-cinescrim'));
  if (slide.type === 'content' && root.dataset.conn && slide.images.length && slide.annotations.length){
    drawConnectors(root, slide, arrowColor(deck));
  }
  renderRings(root, slide, opts);
  renderArrows(root, slide, deck, opts);
  renderMarks(root, slide, opts);
  renderBlocks(root, slide, pal, dark, opts);
  renderAnchor(root, slide, deck, pal, dark);
  if (slide.calloutClick){
    const cb = root.querySelector('[data-box="callout"]');
    if (cb) cb.dataset.click = slide.calloutClick;
  }
  renderTexts(root, slide, opts);
  renderOverlays(root, slide, deck, opts);
  renderFooter(root, slide, deck, pal, dark, opts);
  if (deck.frame && !poster) root.appendChild(el('div', 'lf-frame', edgeFrameCss(slide)));
  return root;
}

function motifSVG(pal, dark){
  const op = dark ? 0.15 : 0.10;
  return svgEl(`
    <circle cx="1330" cy="-60" r="215" fill="none" stroke="${pal.accent}" stroke-width="1.6" opacity="${op}"/>
    <circle cx="1330" cy="-60" r="300" fill="none" stroke="${pal.accent2}" stroke-width="1.2" opacity="${op * 0.6}"/>
    <circle cx="-50" cy="775" r="150" fill="none" stroke="${pal.accent}" stroke-width="1.4" opacity="${op * 0.7}"/>
  `, 'lf-motif');
}

function editable(node, key, opts){
  if (!opts.editor) return node;
  node.dataset.edit = key;
  node.dataset.editable = '1';
  return node;
}

/* A positioned text box whose geometry (x, y, width, font-size) and
   visibility can be overridden per slide and edited on the canvas.
   `def` supplies the layout default; slide.boxes[key] supplies overrides.
   Returns null when the user has deleted (hidden) the box. */
function mkBox(slide, key, def, content, css, opts){
  const o = (slide.boxes && slide.boxes[key]) || {};
  if (o.hidden) return null;
  const x = o.x != null ? o.x : def.x;
  const y = o.y != null ? o.y : def.y;
  const w = o.w != null ? o.w : def.w;
  const fs = o.fs != null ? o.fs : (def.fs != null ? def.fs * textScale : null);
  const node = el('div', 'lf-box', `position:absolute;left:${x}px;top:${y}px;width:${w}px;`
    + (fs != null ? `font-size:${fs}px;` : '') + `z-index:${o.bg && o.front ? 40 : (def.z || 5)};` + (css || '')
    + (o.align ? `text-align:${o.align};` : '')
    + (o.weight ? `font-weight:${o.weight};` : '')
    + (o.italic ? 'font-style:italic;' : '')
    + (o.color ? `color:${o.color};` : '')
    + (o.bg ? `background-color:${o.bg};padding:6px 10px;border-radius:8px;` : ''));
  node.dataset.box = key;
  node.dataset.sel = 'box:' + key;
  if (content != null) setMathContent(node, content);
  if (opts && opts.editor){
    node.dataset.edit = (opts.editKey || key);
    node.dataset.editable = '1';
  }
  return node;
}

/* course outcomes listed on the title slide (its POINTS), plain in every version */
function titleOutcomes(slide){
  return (slide.annotations || []).map(a => stripFill(((a.full && a.full.trim()) || a.text || '').trim())).filter(Boolean);
}
/* title-slide geometry: moved up to make room when it lists course outcomes */
function titleGeom(slide){
  const outs = titleOutcomes(slide);
  if (!outs.length){
    // bundle text blocks low on the title slide: lift the title group so the presenter line clears them
    const top = (slide.blocks || []).reduce((t, b) => Math.min(t, b.y), Infinity);
    const up = isFinite(top) ? Math.max(0, Math.min(160, 470 + 30 + 18 - top)) : 0;
    return { up, outs, outY: 0, presY: 470 - up, fs: 0, lh: 0 };
  }
  const fs = outs.length > 5 ? 15 : 17, lh = Math.round(fs * 1.4);
  const up = 112;
  const outY = (slide.callout ? 392 + 56 : 392) - up;
  const end = outY + 24 + outs.length * lh;
  return { up, outs, outY, fs, lh, presY: Math.max(470 - up, end + 16) };
}
function renderTitle(root, slide, deck, pal, dark, opts){
  const centered = slide.layout === 'titleCenter';
  const kicker = deck.date || 'Lecture';
  const G = titleGeom(slide), up = G.up;
  const kx = centered ? 140 : 96, kw = centered ? 1000 : 1010;
  const ta = centered ? 'text-align:center;' : '';
  if (!deck.look || deck.date) appendBox(root, mkBox(slide, 'kicker', { x: kx, y: 232 - up, w: kw, fs: 16, z: 5 }, kicker,
    `letter-spacing:3.5px;text-transform:uppercase;opacity:.8;color:${dark ? pal.accent2 : (pal.accentInk || pal.accent)};font-weight:600;${ta}`,
    { ...opts, editKey: 'date' }));
  if (!deck.look) root.appendChild(el('div', '', `position:absolute;left:${centered ? 608 : 96}px;top:${272 - up}px;width:64px;height:5px;
    border-radius:3px;background:${pal.accent};z-index:5;`));
  const txt = slide.headline || deck.title;
  appendBox(root, withSerif(mkBox(slide, 'headline',
    { x: centered ? 140 : 96, y: 292 - up, w: 1000, fs: fitHeadlineFS(txt, 1000, 74, 44), z: 5 },
    txt, `line-height:1.06;font-weight:600;${ta}`, opts)));
  // optional subtitle (the title slide's CALLOUT), e.g. "Natural History, Physiology, & Ecology"
  if (slide.callout){
    appendBox(root, withSerif(mkBox(slide, 'callout', { x: centered ? 140 : 96, y: 392 - up, w: 1000, fs: 32, z: 5 },
      slide.callout, `line-height:1.2;font-weight:400;${ta}`, { ...opts, editKey: 'callout' })));
  }
  if (G.outs.length){
    // small plain list under the subtitle
    const box = mkBox(slide, 'outcomes', { x: centered ? 140 : 96, y: G.outY, w: 1000, fs: G.fs, z: 5 }, null,
      `line-height:1.4;${ta}`, { ...opts, editor: false });
    if (box){
      box.appendChild(el('div', '', `font-size:12px;letter-spacing:2.5px;text-transform:uppercase;font-weight:700;opacity:.8;color:${dark ? pal.accent2 : pal.accentInk};margin-bottom:6px;`, 'Course outcomes'));
      (slide.annotations || []).forEach(a => {
        const t = stripFill(((a.full && a.full.trim()) || a.text || '').trim());
        if (!t) return;
        const line = elMath('div', '', `opacity:.88;height:${G.lh}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`, t);
        box.appendChild(editable(line, 'ann:' + a.id, opts));
      });
      appendBox(root, box);
    }
  }
  if (deck.presenter || opts.editor){
    appendBox(root, mkBox(slide, 'presenter', { x: centered ? 140 : 96, y: G.presY, w: centered ? 1000 : 900, fs: 22, z: 5 },
      deck.presenter || 'Presenter name', `opacity:.78;${ta}`, { ...opts, editKey: 'presenter' }));
  }
}
function withSerif(node){ if (node) node.classList.add('serif'); return node; }
function appendBox(root, node){ if (node) root.appendChild(node); return node; }

function renderRoadmap(root, slide, deck, pal, dark, opts){
  const roadmapTxt = slide.headline || 'Roadmap';
  root.appendChild(editable(elMath('div', 'serif',
    `position:absolute;left:96px;top:64px;width:1000px;font-size:${fitHeadlineFS(roadmapTxt, 1000, 46, 30)}px;font-weight:600;z-index:5;`,
    roadmapTxt), 'headline', opts));
  const anns = slide.annotations;
  if (!anns.length){
    if (opts.editor) root.appendChild(el('div', '',
      'position:absolute;left:96px;top:330px;font-size:20px;opacity:.5;z-index:5;',
      'Add POINTS in the outline (or ＋ Label) to build the roadmap.'));
    return;
  }
  const g = roadmapGeom(anns.length, true);
  const mid = `lfarrow-${slide.id}`;
  let lines = `<defs><marker id="${mid}" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto">
    <path d="M1 1 L8 4.5 L1 8" fill="none" stroke="${pal.accent}" stroke-width="1.6"/></marker></defs>`;
  for (let i = 0; i < g.stops.length - 1; i++){
    const a = g.stops[i], b = g.stops[i + 1];
    if (a.col !== b.col) continue;
    if (g.horizontal)
      lines += `<line x1="${a.cx + 53}" y1="${a.cy}" x2="${b.cx - 56}" y2="${a.cy}"
        stroke="${pal.accent}" stroke-width="2" opacity=".8" marker-end="url(#${mid})"/>`;
    else
      lines += `<line x1="${a.cx}" y1="${a.cy + 36}" x2="${a.cx}" y2="${b.cy - 40}"
        stroke="${pal.accent}" stroke-width="2" opacity=".8" marker-end="url(#${mid})"/>`;
  }
  root.appendChild(svgEl(lines, 'lf-conn'));
  const hi = slide.recapHighlight;
  anns.forEach((a, i) => {
    const st = g.stops[i];
    const r = g.horizontal ? 38 : 27;
    const here = hi != null && i === hi;
    // finished stops step back but stay readable (over a photo they also get a soft shadow)
    const fade = hi != null && i < hi ? `opacity:${dark ? .68 : .5};` : '';
    const halo = dark ? 'text-shadow:0 1px 3px rgba(0,0,0,.65);' : '';
    const circStyle = here
      ? `background:${pal.accent};border:2.5px solid ${pal.accent};color:#0b1220;`
      : `border:2.5px solid ${pal.accent};color:${dark ? pal.accent2 : (pal.accentInk || pal.accent)};font-weight:700;`
        + (dark ? 'background:rgba(6,12,18,.55);' : '') + fade;
    const circ = el('div', 'serif', `position:absolute;z-index:6;left:${st.cx - r}px;top:${st.cy - r}px;
      width:${r * 2}px;height:${r * 2}px;border-radius:50%;
      display:flex;align-items:center;justify-content:center;
      font-size:${g.horizontal ? 30 : 22}px;${circStyle}`, String(i + 1));
    root.appendChild(circ);
    if (here){
      const tag = g.horizontal
        ? el('div', '', `position:absolute;z-index:6;left:${st.cx - 100}px;top:${st.cy - r - 30}px;width:200px;
            text-align:center;font-size:12px;font-weight:700;letter-spacing:3px;color:${pal.accent2};`, 'NOW')
        : el('div', '', `position:absolute;z-index:6;left:${st.cx + 58}px;top:${st.cy - r - 24}px;width:300px;
            font-size:12px;font-weight:700;letter-spacing:3px;color:${pal.accent2};`, 'NOW');
      root.appendChild(tag);
    }
    const lbl = g.horizontal
      ? elMath('div', '', `position:absolute;z-index:6;left:${st.cx - 100}px;top:${st.cy + 58}px;width:200px;
          text-align:center;font-size:18px;font-weight:600;line-height:1.3;${fade}${halo}`, a.text)
      : elMath('div', '', `position:absolute;z-index:6;left:${st.cx + 50}px;top:${st.cy - 18}px;width:${g.twoCol ? 440 : 900}px;
          font-size:${g.twoCol ? 25 : 21}px;font-weight:600;line-height:1.25;${fade}${halo}`, annDisplayText(a));
    root.appendChild(editable(lbl, 'ann:' + a.id, opts));
  });
}

function renderSection(root, slide, deck, pal, dark, opts){
  const partNo = deck.slides.filter(s => s.type === 'section')
    .findIndex(s => s.id === slide.id) + 1;
  root.appendChild(el('div', 'serif', `position:absolute;right:46px;bottom:-72px;font-size:330px;
    font-weight:700;line-height:1;z-index:2;opacity:${dark ? '.10' : '.07'};`, pad2(partNo)));
  const centered = slide.layout === 'sectionCenter';
  const ta = centered ? 'text-align:center;' : '';
  root.appendChild(el('div', '', `position:absolute;left:${centered ? 140 : 96}px;top:266px;width:${centered ? 1000 : 600}px;
    font-size:15px;letter-spacing:4px;text-transform:uppercase;font-weight:650;z-index:5;${ta}
    color:${dark ? pal.accent2 : pal.accentInk};`, 'Part ' + pad2(partNo)));
  const sectionW = centered ? 1000 : 820;
  appendBox(root, withSerif(mkBox(slide, 'headline', { x: centered ? 140 : 96, y: 298, w: sectionW, fs: fitHeadlineFS(slide.headline || 'Section', sectionW, 62, 38), z: 5 },
    slide.headline || 'Section', `font-weight:600;line-height:1.1;${ta}`, opts)));
  if (opts.editor && slide.figure && !slide.images.length && !centered)
    addFigHint(root, slide, { x: 900, y: 80, w: 300 });
}

function renderTakeawayChip(root, pal, top = 118){
  root.appendChild(el('div', 'lf-take-chip', `left:${640 - 84}px;top:${top}px;width:168px;
    background:${pal.accent};`, 'Key takeaway'));
}

/* quiz / wrap-up with points: as numbered full-width lines (fill-in decks, or
   whenever the cards along the bottom would be too cramped) */
function takeawayRows(slide, deck){
  const anns = slide.annotations || [];
  if (!anns.length || slide.layout === 'takeawayQuote') return null;
  const n = anns.length, gap = 24, w = Math.min(320, (1120 - (n - 1) * gap) / n), fs = n > 4 ? 17 : (n > 3 ? 18 : 19);
  const cardH = Math.max(...anns.map(a => Math.ceil(fillLen(annDisplayText(a)) / Math.floor((w - 40) / (fs * 0.55))) * fs * 1.35 + 64));
  const cramped = (n > 3 ? 532 : 552) + cardH > 690;
  void cramped;
  const top = 200, bottom = slide.callout ? 600 : 664, W = 1040;
  const hOf = (a, f) => Math.max(1, Math.ceil(fillLen(annDisplayText(a)) / Math.floor((W - 60) / (f * 0.58)))) * f * 1.6;
  let f = 34;
  for (; f > 18; f -= 2){
    const tot = anns.reduce((t, a) => t + hOf(a, f), 0) + (n - 1) * f * 0.7;
    if (top + tot <= bottom) break;
  }
  let y = top;
  return anns.map(a => { const r = { x: 120, y: Math.round(y), w: W, fs: f }; y += hOf(a, f) + f * 0.7; return r; });
}
function renderTakeaway(root, slide, deck, pal, dark, opts){
  const rows = takeawayRows(slide, deck);
  if (rows){
    renderTakeawayChip(root, pal, 50);
    const txt = slide.headline || 'Key takeaways';
    appendBox(root, withSerif(mkBox(slide, 'headline', { x: 150, y: 100, w: 980, fs: fitHeadlineFS(txt, 980, 46, 30), z: 5 },
      txt, 'font-weight:600;line-height:1.15;text-align:center;', opts)));
    slide.annotations.forEach((a, i) => {
      renderAnnBox(root, slide, a, i, rows[i], opts, false, 0, 'lf-notes-pt lf-take-row', true);
      const node = root.lastElementChild;
      if (node) node.dataset.num = i + 1;
    });
    if (slide.callout)
      appendBox(root, mkBox(slide, 'callout', { x: 120, y: 616, w: 1040, fs: 24, z: 5 }, slide.callout,
        'font-style:italic;opacity:.8;text-align:center;', { ...opts, editKey: 'callout' }));
    return;
  }
  renderTakeawayChip(root, pal);
  if (slide.layout === 'takeawayQuote'){
    appendBox(root, withSerif(mkBox(slide, 'callout', { x: 150, y: 210, w: 980, fs: 44, z: 6 },
      slide.callout || slide.headline || 'A memorable line',
      'font-weight:600;line-height:1.22;text-align:center;font-style:italic;', { ...opts, editKey: 'callout' })));
    appendBox(root, mkBox(slide, 'headline', { x: 200, y: 470, w: 880, fs: 22, z: 6 },
      slide.headline || '', 'text-align:center;opacity:.7;', opts));
    return;
  }
  root.appendChild(el('div', '', `position:absolute;left:608px;top:188px;width:64px;height:5px;
    border-radius:3px;background:${pal.accent};z-index:5;`));
  const txt = slide.headline || 'The one thing to remember';
  appendBox(root, withSerif(mkBox(slide, 'headline', { x: 150, y: 232, w: 980, fs: fitHeadlineFS(txt, 980, 54, 32), z: 5 },
    txt, 'font-weight:600;line-height:1.18;text-align:center;', opts)));
  if (slide.callout || opts.editor){
    appendBox(root, mkBox(slide, 'callout', { x: 200, y: 470, w: 880, fs: 22, z: 5 },
      slide.callout || (opts.editor ? 'Optional supporting line (CALLOUT)' : ''),
      'opacity:.78;font-style:italic;text-align:center;', opts));
  }
  if (slide.annotations.length){
    const n = slide.annotations.length, gap = 24, w = Math.min(320, (1120 - (n - 1) * gap) / n);
    const startX = (1280 - (n * w + (n - 1) * gap)) / 2;
    const fs = n > 4 ? 17 : (n > 3 ? 18 : 19);
    const y = n > 3 ? 532 : 552;
    slide.annotations.forEach((a, i) => {
      const def = { x: startX + i * (w + gap), y, w, fs };
      renderAnnBox(root, slide, a, i, def, opts, false, i + 1, 'lf-take');
    });
  }
}

function renderContent(root, slide, deck, pal, dark, opts){
  const accLine = dark ? pal.accent : pal.accentInk;
  const L = contentLayout(slide);
  if (deck.look && slide.look && slide.look.kind !== 'plain'){
    appendBox(root, withSerif(mkBox(slide, 'headline', { ...L.headline, z: 5 }, slide.headline || 'Slide headline', '', opts)));
    if (slide.callout) appendBox(root, mkBox(slide, 'callout', { x: 48, y: 600, w: 1184, fs: 29, z: 35 }, slide.callout, 'font-weight:700;line-height:1.16;letter-spacing:-.01em;text-wrap:pretty;', { ...opts, editKey: 'callout' }));
    return;
  }
  root.dataset.conn = L.connectors ? '1' : '';

  // big centred quote layout
  if (L.bigQuote){
    appendBox(root, withSerif(mkBox(slide, 'callout',
      { x: 150, y: 200, w: 980, fs: 44, z: 6 }, slide.callout || slide.headline || 'A memorable line',
      'font-weight:600;line-height:1.22;text-align:center;font-style:italic;', { ...opts, editKey: 'callout' })));
    appendBox(root, mkBox(slide, 'headline', { ...L.headline, z: 6 },
      slide.headline || '', 'text-align:center;opacity:.7;', opts));
    return;
  }

  // accent rule + headline
  const hbx = { ...L.headline, ...((slide.boxes && slide.boxes.headline) || {}) };
  if (!slide.anchor && !deck.look) root.appendChild(el('div', '', `position:absolute;left:${arrangeKind(slide) === 'center' ? 613 : hbx.x}px;top:${Math.max(deck.frame ? 22 : 6, hbx.y - 14)}px;
    width:54px;height:5px;border-radius:3px;background:${pal.accent};z-index:5;`));
  appendBox(root, withSerif(mkBox(slide, 'headline', { ...L.headline, z: 5 },
    slide.headline || 'Slide headline', 'font-weight:650;line-height:1.14;', opts)));
  renderRootsSay(root, slide, deck, L.headline, opts);

  // annotations, by style
  slide.annotations.forEach((a, i) => {
    const def = L.anns[i];
    if (L.annStyle === 'none' || !def) return;
    if (L.annStyle === 'panel'){
      const p = el('div', 'lf-panel', `left:${def.x}px;top:${def.y}px;width:${def.w}px;height:${def.h}px;`);
      const pp = panelParts(a), tfs = def.tfs || (hasFill(a.text) ? 24 : 22), dfs = def.dfs || 18;
      p.appendChild(el('div', 'serif', `font-size:22px;font-weight:700;color:${accLine};margin-bottom:6px;`, pad2(i + 1)));
      p.appendChild(editable(elMath('div', '', `font-size:${tfs}px;font-weight:650;line-height:1.28;`, pp.title), pp.title === a.text ? 'ann:' + a.id : 'annfull:' + a.id, opts));
      if (pp.detail)
        p.appendChild(editable(elMath('div', '', `font-size:${dfs}px;opacity:.78;margin-top:10px;line-height:1.42;`, pp.detail), 'annfull:' + a.id, opts));
      root.appendChild(p);
    } else if (L.annStyle === 'step' || L.annStyle === 'table'){
      // timeline / table rendered separately below
    } else if (L.annStyle === 'card'){
      renderAnnBox(root, slide, a, i, def, opts, true, i + 1);
    } else if (L.annStyle === 'caption'){
      // a label overlaid on the bottom of its own figure in a multi-figure scene
      renderAnnBox(root, slide, a, i, def, opts, false, 0, 'lf-figcap');
    } else if (L.annStyle === 'label'){
      // filled "chip" label — dark fill/white text by default, or a beige/dark
      // pairing when the label's chip is set to 'light'; the slide's one big
      // takeaway point (if any) gets the wide bottom-banner variant. Chips show
      // the full point (not the short label) since they auto-size to fit it.
      // Plain labels drop the box entirely (scene slides default to plain), and
      // an "open" bottom line is big unboxed text instead of a banner.
      let extra;
      if (def.banner){
        extra = effBottomStyle(slide, deck) === 'open'
          ? 'lf-open-bottom serif'
          : 'lf-chip lf-takeaway-banner' + (a.chip === 'light' ? ' lf-chip-light' : '');
      } else {
        extra = effLabelStyle(slide, deck, a) === 'plain'
          ? 'lf-plain serif'
          : 'lf-chip' + (a.chip === 'light' ? ' lf-chip-light' : '');
      }
      if (L.profile && !def.banner) extra += ' lf-onphoto';
      const openDef = def.banner && extra.includes('lf-open-bottom')
        ? { ...def, fs: openBottomFs(annDisplayText(a)), align: 'right' } : def;
      renderAnnBox(root, slide, a, i, openDef, opts, L.annDetail, 0, extra, !L.scene);
    } else {
      // 'list' → movable annotation box, no chip background
      renderAnnBox(root, slide, a, i, def, opts, L.annDetail, 0, L.board ? (L.numbered ? 'lf-notes-pt lf-take-row' : 'lf-notes-pt') : '', !!L.board);
      if (L.numbered && root.lastElementChild) root.lastElementChild.dataset.num = i + 1;
    }
  });

  if (L.annStyle === 'step' && L.timelineGeom) renderTimeline(root, slide, pal, dark, L.timelineGeom, opts);
  if (L.annStyle === 'table') renderTable(root, slide, pal, dark, opts);

  // callout
  if (slide.callout && L.callout){
    if (L.callout.board){
      appendBox(root, mkBox(slide, 'callout', { ...L.callout, z: 35 }, slide.callout, '', { ...opts, editKey: 'callout' }))?.classList.add('lf-board-bottom');
    } else if (L.lay === 'cinematic'){
      // plain subtitle line over the scrim, not a boxed callout
      appendBox(root, mkBox(slide, 'callout', { ...L.callout, z: 36 }, slide.callout,
        'font-style:italic;line-height:1.4;opacity:.92;', { ...opts, editKey: 'callout' }));
    } else if (L.callout.banner && effBottomStyle(slide, deck) === 'open'){
      // open bottom line: the slide's closing sentence as big unboxed serif text
      const cb = mkBox(slide, 'callout', { ...L.callout, fs: openBottomFs(slide.callout), z: 35 }, slide.callout,
        'font-weight:500;line-height:1.16;' + ((slide.boxes && slide.boxes.callout && slide.boxes.callout.align) ? '' : 'text-align:right;'), opts);
      if (cb) cb.classList.add('serif', 'lf-open-bottom');
      appendBox(root, cb);
    } else if (L.callout.banner){
      // annotated layout: the callout IS the slide's big takeaway banner
      const boxObj = (slide.boxes && slide.boxes.callout) || {};
      const cb = mkBox(slide, 'callout', { ...L.callout, z: 35 }, slide.callout, '', opts);
      if (cb) cb.classList.add('lf-ann', 'lf-chip', 'lf-takeaway-banner', ...(boxObj.chip === 'light' ? ['lf-chip-light'] : []));
      appendBox(root, cb);
    } else {
      const cb = mkBox(slide, 'callout', { ...L.callout, z: 35 }, slide.callout,
        'border-left:4px solid var(--lf-accent);padding:10px 16px;line-height:1.45;font-style:italic;'
        + 'border-radius:0 10px 10px 0;' + calloutBg(dark), opts);
      if (cb) cb.classList.add('lf-callout');
      appendBox(root, cb);
    }
  }

  // scene / profile: a dashed spot for every subject that doesn't have its image yet
  if (opts.editor && (L.scene || L.profile)){
    for (const t of fillTargets(slide)){
      if (t.filled) continue;
      const z = t.zone;
      root.appendChild(el('div', 'lf-scenehint' + (t.kind === 'inset' ? ' oval' : ''), `left:${z.x}px;top:${z.y}px;width:${z.w}px;height:${z.h}px;`,
        (t.subject || t.label || 'subject') + '\n(Fill figures, or click an image in the panel)'));
    }
    return;
  }

  // suggested-figure hint when no image is placed yet
  if (opts.editor && slide.figure && !slide.images.length && L.annStyle !== 'step' && !L.bigQuote && L.lay !== 'gallery' && L.lay !== 'figureGrid'){
    if (L.wantFigure){
      // a dashed placeholder filling the picture's spot, so the slide reads as laid out
      const z = L.figZones[0];
      if (z.w < 900) addFigHint(root, slide, { x: z.x, y: z.y, w: z.w, h: z.h });
      else addFigHint(root, slide, { x: z.x + Math.max(0, (z.w - 360) / 2), y: z.y + Math.max(0, (z.h - 80) / 2), w: Math.min(360, z.w) });
    } else if (L.lay === 'panels'){
      addFigHint(root, slide, { x: 870, y: 50, w: 330 });   // tucked top-right above the cards
    }
  }
}

/* Language scaffolding under the headline: the word's roots, small at the left
   (e.g. ἐχῖνος (ekhînos) 'spine'; δέρμα (dérma) 'skin'), and a pronunciation
   guide centred beneath the title, e.g. (Ast-er-o-de-uh). */
/* a slide's own roots, else (when the deck carries roots forward) the most recent
   roots earlier in the same topic — stopping at a section / roadmap / title slide */
function effRoots(slide, deck){
  if (slide.roots) return slide.roots;
  if (!deck || !deck.carryRoots || slide.type !== 'content') return '';
  const i = deck.slides.indexOf(slide);
  for (let j = i - 1; j >= 0; j--){
    const p = deck.slides[j];
    if (p.type !== 'content') return '';
    if (p.roots) return p.roots;
  }
  return '';
}
function renderRootsSay(root, slide, deck, headDef, opts){
  const roots = effRoots(slide, deck), say = slide.say || '';
  if (!roots && !say) return;
  const hb = (slide.boxes && slide.boxes.headline) || {};
  const hx = hb.x != null ? hb.x : headDef.x, hy = hb.y != null ? hb.y : headDef.y;
  const hfs = hb.fs != null ? hb.fs : headDef.fs * textScale;
  let below = Math.round(hy + hfs * 1.2 + 2);
  if (say){
    appendBox(root, withSerif(mkBox(slide, 'say', { x: hx + 2, y: below, w: Math.max(headDef.w, 700), fs: 22, z: 6 }, `(${say})`,
      'font-weight:400;font-style:italic;opacity:.85;white-space:nowrap;', { ...opts, editKey: 'say' })));
    below += 30;
  }
  if (roots){
    const txt = roots.split(/\s*;\s*/).filter(Boolean).join('   ·   ');
    appendBox(root, withSerif(mkBox(slide, 'roots', { x: hx + 2, y: below, w: Math.max(headDef.w, 900), fs: 16, z: 6 }, txt,
      'line-height:1.3;font-weight:400;opacity:.8;', { ...opts, editKey: 'roots' })));
  }
}

/* one annotation as a movable/resizable label box (merges per-annotation overrides).
   `cardNum` truthy → render as a discrete bordered card with a numbered badge. */
function renderAnnBox(root, slide, a, i, def, opts, showDetail = true, cardNum = 0, extraCls = '', useFull = false){
  const x = a.x != null ? a.x : def.x;
  const y = a.y != null ? a.y : def.y;
  const w = a.w != null ? a.w : def.w;
  const fs = a.fs != null ? a.fs : (def.fs || 19) * textScale;
  const cls = (cardNum ? 'lf-ann lf-anncard lf-box' : 'lf-ann lf-box') + (extraCls ? ' ' + extraCls : '');
  // Non-banner chips use fit-content+max-width via CSS by default.
  // When the user has explicitly dragged to a custom width (a.w != null), honour it with an inline width.
  const isAutoChip = extraCls.includes('lf-chip') && !extraCls.includes('lf-takeaway-banner');
  let widthStyle;
  if (isAutoChip){
    if (a.w != null){
      widthStyle = `width:${a.w}px;max-width:none;`;
    } else {
      // Aim for ~2 lines: set width to ~half the estimated single-line text
      // width, but allow it to grow up to the column width the layout allotted
      // so long labels wrap to ~2 lines rather than clamping narrow and tall.
      widthStyle = `width:${chipAutoW(annDisplayText(a), fs, def.w)}px;`;
    }
  } else {
    widthStyle = `width:${w}px;`;
  }
  const node = el('div', cls, `left:${x}px;top:${y}px;${widthStyle}font-size:${fs}px;`
    + ((a.align || def.align) ? `text-align:${a.align || def.align};` : '')
    + (a.weight ? `font-weight:${a.weight};` : '')
    + (a.italic ? 'font-style:italic;' : '')
    + (a.color ? `color:${a.color};` : '')
    + (a.bg ? `background-color:${a.bg};` + (cardNum ? '' : 'padding:10px 14px;border-radius:10px;') : ''));
  if (a.click) node.dataset.click = a.click;
  node.dataset.id = a.id;
  node.dataset.sel = 'ann:' + a.id;
  if (isAnnotationPoint(a)) node.classList.add('lf-annot');
  if (cardNum) node.appendChild(el('div', 'lf-ann-num', '', String(cardNum)));
  // truncate mode: render the chip label as clickable words for click-to-cut
  if (opts && opts.editor && truncateMode && useFull && isAutoChip){
    node.appendChild(buildCutWords(a));
    root.appendChild(node);
    return;
  }
  const hasFull = a.full && a.full.trim() && a.full.trim() !== a.text.trim();
  let mainText = (useFull && hasFull) ? a.full : a.text;
  if (extraCls.includes('lf-take-row')) mainText = stripLeadNum(mainText);
  const mainKey = (useFull && hasFull) ? 'annfull:' + a.id : 'ann:' + a.id;
  node.appendChild(editable(elMath('div', 'lf-ann-text', '', mainText), mainKey, opts));
  if (showDetail && hasFull)
    node.appendChild(editable(elMath('div', 'lf-ann-full', '', a.full), 'annfull:' + a.id, opts));
  root.appendChild(node);
}

/* the pristine, recoverable original for a label — falls back to the current
   full text for decks created before truncation existed */
function annTruncSource(a){
  return (a.orig && a.orig.trim()) ? a.orig : (a.full || a.text || '');
}
/* which word indices of the original are currently shown — derived from a.full,
   where a gap (cut-out middle) is marked by an ellipsis between kept runs */
function annKeptSet(a, words){
  const full = (a.full || '').trim();
  const kept = new Set();
  if (!full) return kept;
  const segs = full.split(/\s*(?:…|\.\.\.)\s*/).map(s => s.trim()).filter(Boolean);
  let pos = 0;
  for (const seg of segs){
    const sw = seg.split(/\s+/).filter(Boolean);
    let found = -1;
    for (let i = pos; i + sw.length <= words.length; i++){
      let ok = true;
      for (let j = 0; j < sw.length; j++) if (words[i + j] !== sw[j]){ ok = false; break; }
      if (ok){ found = i; break; }
    }
    if (found < 0) continue;            // manual edit that no longer matches — skip
    for (let j = 0; j < sw.length; j++) kept.add(found + j);
    pos = found + sw.length;
  }
  if (!kept.size) for (let i = 0; i < words.length; i++) kept.add(i);  // unmatched → treat all as kept
  return kept;
}
/* rebuild the visible label from a set of kept word indices, marking each
   cut-out gap with an ellipsis */
function keptToFull(words, kept){
  const runs = [];
  let cur = null;
  for (let i = 0; i < words.length; i++){
    if (kept.has(i)){ if (!cur){ cur = []; runs.push(cur); } cur.push(words[i]); }
    else cur = null;
  }
  return runs.map(r => r.join(' ')).join(' … ');
}
function buildCutWords(a){
  const words = annTruncSource(a).split(/\s+/).filter(Boolean);
  const kept = annKeptSet(a, words);
  const wrap = el('div', 'lf-ann-text lf-cut-wrap');
  words.forEach((w, wi) => {
    const sp = el('span', 'lf-cut-word' + (kept.has(wi) ? '' : ' cut'), '', w);
    sp.dataset.cut = wi;
    wrap.appendChild(sp);
    if (wi < words.length - 1) wrap.appendChild(document.createTextNode(' '));
  });
  return wrap;
}
/* commit a new kept-word set as the visible label; the original is snapshotted
   to a.orig the first time so every cut stays reversible */
function applyAnnKept(slide, a, kept){
  const words = annTruncSource(a).split(/\s+/).filter(Boolean);
  if (!words.length) return;
  if (!kept.size) kept = new Set([0]);     // never let a label become empty
  if (!a.orig) a.orig = annTruncSource(a);
  checkpoint();
  a.full = keptToFull(words, kept);
  save();
  renderEditor();
}
/* click a word = clean prefix to there (or restore a cut word); drag across a
   span = cut it out (or restore it if already cut) */
function startWordDrag(e, slide, a, annNode, startIdx){
  const words = annTruncSource(a).split(/\s+/).filter(Boolean);
  const wordEls = Array.from(annNode.querySelectorAll('.lf-cut-word'));
  let curIdx = startIdx, dragged = false;
  const sx = e.clientX, sy = e.clientY;
  const idxAt = (x, y) => {
    const t = document.elementFromPoint(x, y);
    const w = t && t.closest && t.closest('.lf-cut-word');
    if (w && w.closest('[data-sel^="ann:"]') === annNode) return +w.dataset.cut;
    return curIdx;
  };
  const paint = () => {
    const lo = Math.min(startIdx, curIdx), hi = Math.max(startIdx, curIdx);
    wordEls.forEach((w, i) => w.classList.toggle('pending', i >= lo && i <= hi));
  };
  const move = ev => {
    if (!dragged && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
    dragged = true;
    curIdx = idxAt(ev.clientX, ev.clientY);
    paint();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    const kept = annKeptSet(a, words);
    if (!dragged){
      if (kept.has(startIdx)){                       // click kept word → clean prefix
        const k2 = new Set(); for (let i = 0; i <= startIdx; i++) k2.add(i);
        applyAnnKept(slide, a, k2);
      } else {                                        // click cut word → restore it
        kept.add(startIdx); applyAnnKept(slide, a, kept);
      }
    } else {
      const lo = Math.min(startIdx, curIdx), hi = Math.max(startIdx, curIdx);
      let allKept = true;
      for (let i = lo; i <= hi; i++) if (!kept.has(i)){ allKept = false; break; }
      for (let i = lo; i <= hi; i++){ if (allKept) kept.delete(i); else kept.add(i); }
      applyAnnKept(slide, a, kept);
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}
/* promote the truncated-off tail into a new follow-up label, inserted right
   after this one so it reveals on the next click in present mode */
function splitAnnTail(slide, a){
  const words = annTruncSource(a).split(/\s+/).filter(Boolean);
  const kept = annKeptSet(a, words);
  let last = -1; kept.forEach(i => { if (i > last) last = i; });
  const tail = words.slice(last + 1);
  if (!tail.length) return;
  const tailText = tail.join(' ');
  const node = $(`#canvas [data-sel="ann:${a.id}"]`);
  checkpoint();
  const child = {
    id: uid(), text: shortenPoint(tailText), full: tailText, orig: tailText,
    x: a.x, y: a.y, w: a.w, fs: a.fs, align: a.align, color: a.color, bg: a.bg,
    chip: a.chip, splitOf: a.id,
  };
  if (node){
    // pin the parent where it currently sits so adding the child can't reflow it
    if (a.x == null) a.x = Math.round(node.offsetLeft);
    if (a.y == null) a.y = Math.round(node.offsetTop);
    child.x = Math.round(node.offsetLeft);
    child.y = Math.min(Math.round(node.offsetTop + node.offsetHeight + 10), SLIDE_H - 40);
  }
  a.orig = a.full;     // parent is now "complete" at its kept text
  const idx = slide.annotations.findIndex(x => x.id === a.id);
  slide.annotations.splice(idx + 1, 0, child);
  save();
  truncateMode = false;
  state.sel = 'ann:' + child.id;
  renderEditor();
  toast('Split into a follow-up label — it reveals right after this one in present mode');
}

/* split each annotation into a table row: a "term" cell (the short label) and a
   "detail" cell (the full text, with a leading "term:" duplicate stripped so it
   isn't repeated). Used to seed a table from an outline's POINTS. */
function tableRows(slide){
  return (slide.annotations || []).map(a => {
    // a fill-in line is kept whole: split it at its first colon ("Lead: [[97%]] from people")
    if (hasFill(a.full) && (a.text || '').trim() === (a.full || '').trim()){
      const m = a.full.trim().match(/^([^\[:]+?)\s*:\s*(.+)$/);
      if (m) return [m[1], m[2]];
    }
    const term = (a.text || '').trim();
    let body = (a.full || '').trim();
    if (term){
      const re = new RegExp('^' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[:.\\-–—]+\\s*', 'i');
      body = body.replace(re, '').trim();
    }
    if (body === term) body = '';
    return [term, body];
  });
}

/* The table's cell grid (rows × columns). Once a table has been edited it lives
   on slide.table; before that it's derived on the fly from the annotations so a
   freshly-parsed outline renders without mutating the slide. */
function tableGrid(slide){
  const hasTable = Array.isArray(slide.table) && slide.table.length;
  const src = hasTable ? slide.table : tableRows(slide);
  if (!src.length) return [['', '']];
  // respect a real table's column count (min 1); a derived one is always 2-wide
  const cols = hasTable ? Math.max(1, ...src.map(r => r.length)) : Math.max(2, ...src.map(r => r.length));
  return src.map(r => { const c = r.map(x => (x == null ? '' : String(x))); while (c.length < cols) c.push(''); return c; });
}
/* materialise slide.table (mutating) so add/delete/edit ops have a home */
function ensureTable(slide){ slide.table = tableGrid(slide); return slide.table; }
/* keep annotations a coherent projection of the table so other layouts, the
   outline export and Deck Check still see the content (col 0 = label, the rest
   joined into the detail). Reuses existing ids where it can. */
function syncAnnsFromTable(slide){
  const prev = slide.annotations || [];
  slide.annotations = (slide.table || []).map((row, i) => {
    const term = (row[0] || '').trim();
    const rest = row.slice(1).map(c => (c || '').trim()).filter(Boolean).join(' — ');
    const a = prev[i] || { id: uid(), x: null, y: null };
    a.text = term || (rest ? shortenPoint(rest) : 'Row');
    a.full = rest ? (term ? term + ': ' + rest : rest) : term;
    a.orig = a.full;
    return a;
  });
}
function tableAddRow(slide, at){
  checkpoint();
  const t = ensureTable(slide), cols = (t[0] || ['', '']).length;
  t.splice(at == null ? t.length : at + 1, 0, Array(cols).fill(''));
  syncAnnsFromTable(slide); refreshAll();
}
function tableDelRow(slide, i){
  const t = ensureTable(slide);
  if (t.length <= 1){ toast('A table needs at least one row'); return; }
  checkpoint(); t.splice(i, 1); syncAnnsFromTable(slide); refreshAll();
}
function tableAddCol(slide, at){
  checkpoint();
  const t = ensureTable(slide), cols = (t[0] || ['']).length;
  const idx = at == null ? cols : at + 1;
  t.forEach(r => r.splice(idx, 0, ''));
  syncAnnsFromTable(slide); refreshAll();
}
function tableDelCol(slide, j){
  const t = ensureTable(slide), cols = (t[0] || ['']).length;
  if (cols <= 1){ toast('A table needs at least one column'); return; }
  checkpoint(); t.forEach(r => r.splice(j, 1)); syncAnnsFromTable(slide); refreshAll();
}
/* column widths: a fixed-ish first (label) column, the rest split evenly */
function tableColWidths(nCols, width){
  if (nCols <= 1) return [width];
  const first = Math.min(250, Math.round(width * 0.26));
  const rest = (width - first) / (nCols - 1);
  return [first, ...Array(nCols - 1).fill(rest)];
}

function renderTable(root, slide, pal, dark, opts){
  const grid = tableGrid(slide);
  if (!grid.length) return;
  const x0 = 80, top = 166, width = 1120;
  const budget = (slide.callout ? 590 : 646) - top;
  const nCols = grid[0].length;
  const colW = tableColWidths(nCols, width);
  const padX = 16, padY = 10;
  const linesAt = (text, w, f) => {
    const cpl = Math.max(6, Math.floor((w - padX * 2) / (f * 0.52)));
    return Math.max(1, Math.ceil(fillLen(text || ' ') / cpl));
  };
  let fs = grid.some(r => r.some(hasFill)) ? 28 : 20, rowHs = [];
  for (; fs >= 12; fs--){
    const lh = fs * 1.34;
    rowHs = grid.map(row => Math.max(1, ...row.map((c, j) => linesAt(c || ' ', colW[j], fs))) * lh + padY * 2);
    if (rowHs.reduce((s, h) => s + h, 0) <= budget) break;
  }
  const table = el('div', 'lf-table', `left:${x0}px;top:${top}px;width:${width}px;`);
  grid.forEach((row, i) => {
    const tr = el('div', 'lf-trow' + (i % 2 ? ' alt' : ''), `min-height:${Math.round(rowHs[i])}px;`);
    row.forEach((cell, j) => {
      const c = el('div', j === 0 ? 'lf-th' : 'lf-td', `flex:0 0 ${Math.round(colW[j])}px;font-size:${fs}px;`);
      c.appendChild(editable(elMath('div', '', '', cell), `tcell:${i}:${j}`, opts));
      tr.appendChild(c);
    });
    table.appendChild(tr);
  });
  root.appendChild(table);

  if (!opts.editor) return;
  // editor-only add/delete controls floating in the slide margins
  const ctl = (cls, label, title, fn, css) => {
    const b = el('button', 'lf-tctl ' + cls, css, label);
    b.type = 'button'; b.title = title;
    b.addEventListener('pointerdown', e => e.stopPropagation());
    b.addEventListener('click', e => { e.stopPropagation(); fn(); });
    root.appendChild(b);
  };
  let cy = top;
  grid.forEach((row, i) => {
    ctl('lf-tctl-x', '×', 'Delete this row', () => tableDelRow(slide, i),
      `left:${x0 - 26}px;top:${cy + rowHs[i] / 2 - 11}px;`);
    cy += rowHs[i];
  });
  ctl('lf-tctl-add', '＋ Row', 'Add a row', () => tableAddRow(slide), `left:${x0}px;top:${cy + 8}px;`);
  let cx = x0;
  colW.forEach((w, j) => {
    if (nCols > 1)
      ctl('lf-tctl-x', '×', 'Delete this column', () => tableDelCol(slide, j),
        `left:${cx + w / 2 - 11}px;top:${top - 26}px;`);
    cx += w;
  });
  ctl('lf-tctl-add', '＋ Col', 'Add a column', () => tableAddCol(slide), `left:${cx + 8}px;top:${top - 4}px;`);
}

function renderTimeline(root, slide, pal, dark, g, opts){
  const mid = `lftl-${slide.id}`;
  let lines = `<defs><marker id="${mid}" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto">
    <path d="M1 1 L8 4.5 L1 8" fill="none" stroke="${pal.accent}" stroke-width="1.6"/></marker></defs>`;
  for (let i = 0; i < g.stops.length - 1; i++){
    const a = g.stops[i], b = g.stops[i + 1];
    if (g.horizontal) lines += `<line x1="${a.cx + 50}" y1="${a.cy}" x2="${b.cx - 54}" y2="${a.cy}" stroke="${pal.accent}" stroke-width="2" opacity=".8" marker-end="url(#${mid})"/>`;
    else lines += `<line x1="${a.cx}" y1="${a.cy + 34}" x2="${a.cx}" y2="${b.cy - 38}" stroke="${pal.accent}" stroke-width="2" opacity=".8" marker-end="url(#${mid})"/>`;
  }
  root.appendChild(svgEl(lines, 'lf-conn'));
  slide.annotations.forEach((a, i) => {
    const st = g.stops[i]; if (!st) return;
    const r = g.horizontal ? 36 : 26;
    root.appendChild(el('div', 'serif', `position:absolute;z-index:6;left:${st.cx - r}px;top:${st.cy - r}px;
      width:${r * 2}px;height:${r * 2}px;border:2.5px solid ${pal.accent};border-radius:50%;
      display:flex;align-items:center;justify-content:center;font-size:${g.horizontal ? 28 : 20}px;font-weight:700;color:${dark ? pal.accent2 : (pal.accentInk || pal.accent)};`, String(i + 1)));
    const lbl = g.horizontal
      ? elMath('div', '', `position:absolute;z-index:6;left:${st.cx - 100}px;top:${st.cy + 54}px;width:200px;text-align:center;font-size:17px;font-weight:600;line-height:1.3;`, a.text)
      : elMath('div', '', `position:absolute;z-index:6;left:${st.cx + 54}px;top:${st.cy - 14}px;width:900px;font-size:20px;font-weight:600;line-height:1.3;`, a.text);
    root.appendChild(editable(lbl, 'ann:' + a.id, opts));
  });
}
function calloutBg(dark){
  return dark ? 'background:rgba(255,255,255,.06);'
              : 'background:rgba(255,255,255,.88);color:#22323e;box-shadow:0 6px 16px rgba(15,30,45,.07);';
}

function addFigHint(root, slide, def){
  const o = (slide.boxes && slide.boxes.fig) || {};
  if (o.hidden) return;
  const x = o.x != null ? o.x : def.x, y = o.y != null ? o.y : def.y, w = o.w != null ? o.w : def.w;
  const hint = el('div', 'lf-fighint lf-box', `position:absolute;left:${x}px;top:${y}px;width:${w}px;z-index:6;`
    + (def.h && o.y == null ? `height:${def.h}px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;text-align:center;` : ''));
  hint.dataset.box = 'fig';
  hint.dataset.sel = 'box:fig';
  hint.dataset.fighint = '1';
  hint.appendChild(el('div', '', 'font-weight:650;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;opacity:.8;', 'Suggested figure — click to search'));
  hint.appendChild(el('div', '', 'margin-top:4px;', slide.figure));
  root.appendChild(hint);
}

/* effective alt text for an image: a hand-written description wins; a
   decorative image gets empty alt; otherwise fall back to the slide's FIGURE
   (for the main image) and finally the source's title. Consumed by every
   export so screen readers and accessibility checkers get real descriptions. */
function imgAlt(slide, im){
  if (im.decorative) return '';
  if (im.desc && im.desc.trim()) return im.desc.trim();
  const primary = slide && slide.images && slide.images[0] && slide.images[0].id === im.id;
  if (primary && slide.figure && slide.figure.trim()) return slide.figure.trim();
  return (im.attr && im.attr.title) || '';
}

/* does an alt string look like a scraped page title / source credit rather than
   a real description? (the provider-title fallbacks we want to replace) */
function altLooksJunk(s){
  s = (s || '').trim();
  if (!s) return true;
  if (/wikipedia|\bnews\b|\bPBS\b|\bNPR\b|getty|shutterstock|istock|stock photo|\balamy\b|\bflickr\b|123rf|dreamstime|unsplash|pexels|pixabay/i.test(s)) return true;
  if (/ \| |https?:|www\.|\.(com|org|net|gov|io)\b/i.test(s)) return true;
  if (/ - [A-Z][a-z]+ ?(Photography|Wildlife|News|Media|Stock)/.test(s)) return true;
  return false;
}
/* a cheap fingerprint of the underlying photo, so we can tell when an image has
   been swapped/fine-tuned since its description was written (and only then pay
   to re-describe it). Uses im.src so a cut-out/border toggle doesn't count. */
function imgFingerprint(im){
  const s = im.src || '';
  return s.length + ':' + s.slice(0, 24) + s.slice(-24);
}
/* does an image need a (fresh) description before export?
   - hand-written descriptions are never touched
   - an AI description is redone only if the image changed since it was written
   - an image with a baseline whose photo changed is stale → redo
   - otherwise only junk/empty alt needs work
   With force:true, everything except a hand-written description is (re)described. */
function altNeedsWork(slide, im, force){
  if (im.decorative) return false;
  if (im.desc && im.desc.trim() && !im.descAI) return false;   // hand-written: sacred
  if (force) return true;
  const fp = imgFingerprint(im);
  if (im.descAI) return im.altFor !== fp;                       // AI alt: redo only if the photo changed
  if (im.altFor && im.altFor !== fp) return true;              // baseline alt, photo changed → stale
  return altLooksJunk(imgAlt(slide, im));                       // else: only junk/empty
}

function renderImages(root, slide, opts){
  const fullBleed = slide.type === 'content' && contentLayout(slide).fullBleed;
  slide.images.forEach((im, i) => {
    const bleed = fullBleed && i === 0;
    const edge = !!im.edge && !im.cutout && !bleed;
    const z = bleed ? 1 : edge ? 2 : (im.z != null ? im.z : 10 + i);
    const node = el('div', 'lf-img ' + (bleed ? 'bleed ' : edge ? 'edge ' : '') + (im.cutout ? 'cut' : 'photo')
      + (edge ? '' : im.oval && !im.cutout && !bleed ? ' oval' : (im.border && !bleed ? ' bordered' : '')),
      `left:${im.x}px;top:${im.y}px;width:${im.w}px;height:${im.h}px;z-index:${z};`);
    node.dataset.id = im.id;
    node.dataset.sel = 'img:' + im.id;
    if (im.click) node.dataset.click = im.click;
    if (im.flat) node.classList.add('flat');
    if (im.whole) node.classList.add('whole');
    if (im.draw){
      // a board drawing: shown on the presenter/full versions, an empty frame on the projector
      node.classList.add('lf-draw');
      if (root.dataset.fv !== 'projector'){
        if (im.src){
          const dimg = document.createElement('img');
          dimg.src = im.src; dimg.alt = imgAlt(slide, im); dimg.draggable = false;
          node.appendChild(dimg);
        } else {
          const t = el('div', 'lf-draw-text');
          t.appendChild(el('b', '', '', im.drawFile ? 'Drawing file needed' : root.dataset.fv === 'presenter' ? 'Draw on the board' : 'Diagram'));
          t.appendChild(document.createTextNode(im.drawFile ? im.drawFile : (im.drawText || '')));
          node.appendChild(t);
        }
      }
      root.appendChild(node);
      return;
    }
    const img = document.createElement('img');
    img.src = (im.cutout && im.cutSrc) ? im.cutSrc : im.src;
    img.alt = imgAlt(slide, im);
    img.draggable = false;
    const back = bleed ? null : imageBacking(im, root.classList.contains('dark'), root.classList.contains('has-bg'));
    if (back || (im.graphic && im.cutout)) node.classList.add('graphic');
    if (back) node.appendChild(el('div', 'lf-back ' + back));
    // a set border (lecture bundles): crisp, its own width and colour
    if (edge) img.style.objectPosition = focusCss(im);
    if (edge && im.shape){
      node.classList.add('shaped', 'shape-' + im.shape);
      node.appendChild(el('div', 'lf-rim', `position:absolute;inset:0;background:${im.shape === 'pill' ? '#ffffff' : 'var(--lf-accent)'};clip-path:path('${shapePath(im.shape, im.w, im.h)}');`));
      img.style.position = 'relative'; img.style.clipPath = `path('${shapePath(im.shape, im.w, im.h, shapeRim(im))}')`;
    }
    if (im.borderW != null && !im.cutout && !bleed && !edge)
      img.style.cssText = im.borderW ? `border:${im.borderW}px solid ${im.borderColor || '#ffffff'};box-sizing:border-box;background:${im.borderColor || '#ffffff'}`
        : 'border:none';
    node.appendChild(img);
    root.appendChild(node);
  });
}

/* connector lines from labels to the figure — reads live DOM positions so it stays correct mid-drag */
function drawConnectors(root, slide, color){
  root.querySelector('.lf-conn[data-role="ann"]')?.remove();
  if (!color) return;                       // arrows turned off
  const annNodes = Array.from(root.querySelectorAll('.lf-ann')).filter(n => !n.classList.contains('lf-unrevealed') && !n.classList.contains('lf-takeaway-banner'));
  if (!annNodes.length) return;
  const imgNodes = Array.from(root.querySelectorAll('.lf-img'));
  let fig;
  if (imgNodes.length){
    let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
    for (const n of imgNodes){
      const x = parseFloat(n.style.left), y = parseFloat(n.style.top);
      const w = parseFloat(n.style.width), h = parseFloat(n.style.height);
      x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x + w); y2 = Math.max(y2, y + h);
    }
    fig = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  } else fig = { ...FIGZONE };

  const isWhite = color.toLowerCase() === '#ffffff';
  const halo = isWhite ? 'rgba(0,0,0,.5)' : 'rgba(255,255,255,.7)';   // opposite-colour underlay keeps the arrow legible on busy photos
  const mid = 'lfarr-' + slide.id;
  let inner = `<defs><marker id="${mid}" markerWidth="11" markerHeight="11" refX="7.5" refY="4.5" orient="auto">`
    + `<path d="M1 1 L8.6 4.5 L1 8" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>`;
  annNodes.forEach((n, i) => {
    const pos = { x: parseFloat(n.style.left), y: parseFloat(n.style.top) };
    const w = n.offsetWidth || ANN_W;
    const h = n.offsetHeight || estimateAnnH(n.textContent);
    const ann = slide.annotations.find(a => a.id === n.dataset.id);
    const { a, t } = annLeader(fig, ann, pos, w, h);
    const dx = t.x - a.x, dy = t.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const bow = Math.min(34, len * 0.18) * (i % 2 ? 1 : -1);
    const cx = (a.x + t.x) / 2 - dy / len * bow;
    const cy = (a.y + t.y) / 2 + dx / len * bow;
    const d = `M${a.x.toFixed(1)} ${a.y.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${t.x.toFixed(1)} ${t.y.toFixed(1)}`;
    inner += `<path d="${d}" fill="none" stroke="${halo}" stroke-width="4.5" stroke-linecap="round" opacity=".55"/>`
      + `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" marker-end="url(#${mid})"/>`;
  });
  const svg = svgEl(inner, 'lf-conn');
  svg.dataset.role = 'ann';
  root.appendChild(svg);
}

/* TEXT_BLOCKS from a lecture bundle: text set straight on the slide in its own box
   (no cards). open: bold headline + body. left-rule: the same, kept for older bundles (no rule is drawn).
   stat: a big number or phrase over a short label. step: "01" numerals in the accent.
   strike: a crossed-out headline in muted ink. Optional leader line to a picture. */
const BLOCK_STEP_RE = /^\s*(\d{1,3})[.)]?(?:\s+([\s\S]*))?$/;
const BLOCK_NUM_RE = /((?<![A-Za-z\d.,])\d+(?:[.,]\d+)*%?)/;   // not the 3 in cm3
const BLOCK_NUM_K = 1.4;                    // how much bigger a key number is than its heading
const isExampleBlock = b => b.style !== 'stat' && b.style !== 'step' && /^\s*examples?\s*:?\s*$/i.test(b.headline || '');
const blockBodyInk = (dark, onPhoto) => onPhoto ? (dark ? '#dde7f0' : '#26343f') : dark ? '#b4c3d2' : '#46555f';
/* "01" alone over its text (a quiz question): the numeral hangs beside the text */
const isBareStep = b => b.style === 'step' && !!b.body && /^\s*\d{1,3}[.)]?\s*$/.test(b.headline || '');
const blockStepCol = b => Math.round(b.hfs * 1.55);   // the numeral's column
/* a heading's words: a step's numeral hangs to the left, a stat's numbers are larger and in colour */
function fillBlockHead(h, b, c){
  const sm = b.style === 'step' && BLOCK_STEP_RE.exec(b.headline);
  h.textContent = ''; delete h.dataset.mathRaw;
  h.style.display = sm && sm[2] ? 'flex' : ''; h.style.alignItems = sm ? 'baseline' : '';
  if (sm){
    const num = el('span', 'lf-block-num', `color:${c.acc};font-size:1.35em;line-height:1;font-weight:400;flex:none;display:inline-block;${sm[2] || isBareStep(b) ? `width:${blockStepCol(b)}px;` : ''}`);
    num.textContent = String(+sm[1]) + (sm[2] ? ' ' : '');
    h.appendChild(num);
    if (sm[2]){ const rest = el('span', ''); setMathContent(rest, sm[2]); h.appendChild(rest); }
  } else if (b.style === 'stat' && BLOCK_NUM_RE.test(b.headline) && !hasFill(b.headline) && !b.headline.includes('$')){
    b.headline.split(BLOCK_NUM_RE).forEach((t, i) => {
      if (!t) return;
      const n = el('span', '', i % 2 ? `color:${c.acc};` + (b.flowed ? `font-size:${BLOCK_NUM_K}em;line-height:1;` : '') : '');
      n.textContent = t; h.appendChild(n);
    });
  } else setMathContent(h, b.headline);
}
function renderBlocks(root, slide, pal, dark, opts){
  const poster = root.classList.contains('poster'), muted = poster ? POSTER_INK : blockBodyInk(dark, root.classList.contains('has-bg'));
  for (const b of slide.blocks || []){
    const c = blockColors(b.accent, pal, dark);
    if (b.style === 'stat' && b.flowed) c.acc = blockColors('ochre', pal, dark).acc;
    if (b.style === 'step') c.acc = blockColors('ochre', pal, dark).acc;
    if (b.color) c.ink = b.color;
    const ex = isExampleBlock(b);
    const node = el('div', 'lf-block lf-block-' + b.style, `position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;`
      + `z-index:48;text-align:${b.align};color:${c.ink};` + (dark ? 'text-shadow:0 1px 3px rgba(0,0,0,.55);' : '')
      + (ex ? `font-size:${b.bfs}px;line-height:1.32;font-style:italic;color:${b.color || muted};` : '')
      + (b.bg ? `background-color:${b.bg};padding:8px 12px;border-radius:8px;` : ''));
    if (ex) node.classList.add('serif');
    const bare = isBareStep(b);
    if (bare){ node.style.display = 'flex'; node.style.alignItems = 'baseline'; }
    node.style.textWrap = 'pretty';           // no single word left alone on a last line
    node.dataset.sel = 'block:' + b.id;
    if (b.click) node.dataset.click = b.click;
    if (b.headline){
      const h = el(ex ? 'span' : 'div', 'lf-block-h' + (ex ? '' : ' serif'), ex ? `font-size:${b.bfs}px;`
        : `font-size:${b.hfs}px;font-weight:${b.style === 'step' && !b.body ? 400 : 700};line-height:${b.style === 'stat' ? 1.08 : b.style === 'step' ? 1.2 : 1.14};`
        + (b.style === 'stat' && !BLOCK_NUM_RE.test(b.headline) ? `color:${b.color || c.acc};` : '')
        + (b.style === 'strike' ? `color:${c.muted};text-decoration:line-through;text-decoration-thickness:2px;` : ''));
      if (ex) setMathContent(h, b.headline.replace(/\s*:\s*$/, '')); else fillBlockHead(h, b, c);
      const num = poster && b.style === 'open' && slide.type !== 'title' && posterNum(b.headline, b.hfs);
      if (num){ h.style.paddingLeft = num.w.toFixed(1) + 'px'; h.style.textIndent = -num.w.toFixed(1) + 'px'; }
      if (opts && opts.editor){ h.dataset.edit = 'blockh:' + b.id; h.dataset.editable = '1'; }
      node.appendChild(h);
      if (ex) node.appendChild(document.createTextNode(': '));
    }
    if (b.body){
      const sm = b.style === 'step' && BLOCK_STEP_RE.exec(b.headline || '');
      const bd = el(ex ? 'span' : 'div', 'lf-block-b', `font-size:${b.bfs}px;` + (ex ? '' : `font-weight:400;line-height:1.32;${bare ? '' : 'margin-top:3px;'}`
        + (sm && sm[2] ? `margin-left:${blockStepCol(b)}px;` : '') + `color:${b.color || (bare ? c.ink : muted)};`));
      setMathContent(bd, b.body);
      if (opts && opts.editor){ bd.dataset.edit = 'blockb:' + b.id; bd.dataset.editable = '1'; }
      node.appendChild(bd);
    }
    root.appendChild(node);
    const L = blockPointerLine(b);
    if (L){
      const col = /ochre|accent|gold/.test(b.accent) ? c.acc : c.ink;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'lf-mark lf-leader');
      svg.setAttribute('viewBox', `0 0 ${BUNDLE_W} ${BUNDLE_H}`);
      svg.innerHTML = `<line x1="${L.x1}" y1="${L.y1}" x2="${L.x2}" y2="${L.y2}" stroke="${col}" stroke-width="2" stroke-linecap="round"/>`
        + `<circle cx="${L.x2}" cy="${L.y2}" r="5" fill="${col}" stroke="${dark ? '#0b1620' : '#ffffff'}" stroke-width="1.5"/>`
        + (opts && opts.editor ? `<line class="lf-mark-hit" x1="${L.x1}" y1="${L.y1}" x2="${L.x2}" y2="${L.y2}"/>` : '');
      if (opts && opts.editor) svg.dataset.sel = 'leader:' + b.id;
      if (b.click) svg.dataset.click = b.click;
      root.appendChild(svg);
    }
  }
}

function renderTexts(root, slide, opts){
  (slide.texts || []).forEach(t => {
    // auto-fit to content until the user drags a side handle (which sets t.w)
    const sizing = t.w != null ? `width:${t.w}px;` : `width:max-content;max-width:${TEXT_AUTO_MAX}px;`;
    const node = el('div', 'lf-box', `position:absolute;left:${t.x}px;top:${t.y}px;${sizing}`
      + `font-size:${t.fs || 32}px;font-weight:600;line-height:1.3;z-index:60;`
      + (t.italic ? 'font-style:italic;' : '') + (t.align ? `text-align:${t.align};` : '')
      + (t.color ? `color:${t.color};` : '')
      + (t.bg ? `background-color:${t.bg};padding:8px 12px;border-radius:8px;` : ''));
    node.dataset.sel = 'text:' + t.id;
    if (t.click) node.dataset.click = t.click;
    setMathContent(node, t.text);
    if (opts.editor){ node.dataset.edit = 'text:' + t.id; node.dataset.editable = '1'; }
    root.appendChild(node);
  });
}

/* Recurring "motif" overlays defined once on the deck and shown on every slide
   (or every slide of a chosen type) — e.g. an etymology block or a footer line.
   Editing, moving, recolouring or deleting one on any slide updates the shared
   deck element, so it stays consistent everywhere with no copy-paste. */
function renderOverlays(root, slide, deck, opts){
  (deck.overlays || []).forEach(o => {
    if (o.type && o.type !== 'text') return;                 // v1: text overlays only
    if (o.scope && o.scope !== 'all' && o.scope !== slide.type) return;
    const sizing = o.w != null ? `width:${o.w}px;` : `width:max-content;max-width:${TEXT_AUTO_MAX}px;`;
    const cls = 'lf-box lf-overlay' + (opts.editor ? ' lf-overlay-edit' : '');
    const node = el('div', cls, `position:absolute;left:${o.x}px;top:${o.y}px;${sizing}`
      + `font-size:${o.fs || 20}px;font-weight:600;line-height:1.3;z-index:62;`
      + (o.italic ? 'font-style:italic;' : '') + (o.align ? `text-align:${o.align};` : '')
      + (o.color ? `color:${o.color};` : '')
      + (o.bg ? `background-color:${o.bg};padding:8px 12px;border-radius:8px;` : ''));
    node.dataset.sel = 'overlay:' + o.id;
    setMathContent(node, o.text);
    if (opts.editor){ node.dataset.edit = 'overlay:' + o.id; node.dataset.editable = '1'; }
    root.appendChild(node);
  });
}

/* Free arrows the user can draw between any two points (great for process /
   concept diagrams — flow, cycles, cause→effect). Endpoints are absolute slide
   coordinates; in the editor each arrow gets a fat transparent hit-line (drag to
   move the whole arrow) and two endpoint handles (drag to re-aim an end). */
function arrowDefaultColor(slide){ return isDark(slide) ? '#e9f1f8' : '#1f2d3a'; }

/* arrow geometry: straight, or a quadratic curve bowed by `bend` px along the normal */
function arrowCtrl(a){
  const mx = (a.from.x + a.to.x) / 2, my = (a.from.y + a.to.y) / 2;
  const dx = a.to.x - a.from.x, dy = a.to.y - a.from.y, len = Math.hypot(dx, dy) || 1;
  const b = a.bend || 0;
  return { x: mx - dy / len * b, y: my + dx / len * b };
}
/* unit vector along the arrow at its tip */
function arrowTipDir(a){
  const c = a.bend ? arrowCtrl(a) : a.from;
  const ux = a.to.x - c.x, uy = a.to.y - c.y, L = Math.hypot(ux, uy) || 1;
  return { ux: ux / L, uy: uy / L };
}
/* path d, optionally ending `trim` px short of the tip (so a thick shaft never pokes through its head) */
function arrowPathD(a, trim = 0){
  const { ux, uy } = arrowTipDir(a);
  const ex = (a.to.x - ux * trim).toFixed(1), ey = (a.to.y - uy * trim).toFixed(1);
  if (!a.bend) return `M${a.from.x} ${a.from.y} L${ex} ${ey}`;
  const c = arrowCtrl(a);
  return `M${a.from.x} ${a.from.y} Q${c.x.toFixed(1)} ${c.y.toFixed(1)} ${ex} ${ey}`;
}
/* the curve's own midpoint (where the bend handle sits) */
function arrowMid(a){
  const c = arrowCtrl(a);
  return { x: 0.25 * a.from.x + 0.5 * c.x + 0.25 * a.to.x, y: 0.25 * a.from.y + 0.5 * c.y + 0.25 * a.to.y };
}
/* a point on the curve at t (for exporting curves as short segments) */
function arrowAt(a, t){
  const c = a.bend ? arrowCtrl(a) : { x: (a.from.x + a.to.x) / 2, y: (a.from.y + a.to.y) / 2 };
  const u = 1 - t;
  return { x: u * u * a.from.x + 2 * u * t * c.x + t * t * a.to.x, y: u * u * a.from.y + 2 * u * t * c.y + t * t * a.to.y };
}
/* triangular head for a story arrow; `grow` enlarges it (for the outline pass) */
function arrowHeadPts(a, w, grow = 0){
  const { ux, uy } = arrowTipDir(a);
  const len = w * 2.4 + grow * 1.7, half = w * 1.55 + grow;
  const tx = a.to.x + ux * grow, ty = a.to.y + uy * grow;
  const bx = a.to.x - ux * len, by = a.to.y - uy * len;
  const p = (x, y) => `${x.toFixed(1)},${y.toFixed(1)}`;
  return `${p(tx, ty)} ${p(bx - uy * half, by + ux * half)} ${p(bx + uy * half, by - ux * half)}`;
}
function arrowsSVG(slide, opts){
  const arrows = slide.arrows || [];
  if (!arrows.length) return null;
  const def = arrowDefaultColor(slide);
  let defs = '', body = '', overlay = '';
  arrows.forEach((a, i) => {
    const d = arrowPathD(a);
    body += `<g class="lf-arrow-g"${a.click ? ` data-click="${a.click}"` : ''}>`;
    if (a.style === 'story'){
      // the hand-drawn "story" arrow: thick white shaft, black outline, big head, soft shadow
      const col = a.color || '#ffffff', ol = '#111820';
      const w = a.width || 16, trim = w * 2.1;
      body += `<g class="lf-story">`
        + `<path class="lf-arrow-line" data-arid="${a.id}" d="${arrowPathD(a, trim)}" fill="none" stroke="${ol}" stroke-width="${w + 7}" stroke-linecap="round"/>`
        + `<polygon points="${arrowHeadPts(a, w, 4)}" fill="${ol}" stroke="${ol}" stroke-width="2" stroke-linejoin="round"/>`
        + `<path d="${arrowPathD(a, trim)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`
        + `<polygon points="${arrowHeadPts(a, w)}" fill="${col}"/></g>`;
    } else {
      const col = a.color || def;
      const w = a.width || 3;
      const mk = `lfarw-${slide.id}-${i}`;
      defs += `<marker id="${mk}" markerWidth="11" markerHeight="11" refX="7.5" refY="4.5" orient="auto" markerUnits="userSpaceOnUse">`
        + `<path d="M1 1 L9.5 4.5 L1 8 Z" fill="${col}"/></marker>`;
      body += `<path class="lf-arrow-line" data-arid="${a.id}" d="${d}" fill="none" `
        + `stroke="${col}" stroke-width="${w}" stroke-linecap="round" marker-end="url(#${mk})"/>`;
    }
    body += '</g>';
    if (opts.editor){
      const m = arrowMid(a);
      overlay += `<path class="lf-arrow-hit" data-sel="arrow:${a.id}" data-arid="${a.id}" d="${d}" fill="none"/>`
        + `<circle class="lf-arrow-end" data-arid="${a.id}" data-end="from" cx="${a.from.x}" cy="${a.from.y}" r="6"/>`
        + `<circle class="lf-arrow-end" data-arid="${a.id}" data-end="to" cx="${a.to.x}" cy="${a.to.y}" r="6"/>`
        + `<circle class="lf-arrow-end lf-arrow-bend" data-arid="${a.id}" data-end="mid" cx="${m.x.toFixed(1)}" cy="${m.y.toFixed(1)}" r="5"><title>Drag to curve the arrow</title></circle>`;
    }
  });
  return svgEl(`<defs>${defs}</defs>${body}${overlay}`, 'lf-arrows');
}
function renderArrows(root, slide, deck, opts){
  const svg = arrowsSVG(slide, opts);
  if (svg) root.appendChild(svg);
}

/* redraw the arrows layer in place during a drag */
function setArrowGeom(svg, a){
  if (!svg || !svg.parentNode) return;
  const fresh = arrowsSVG(cur(), { editor: true });
  if (!fresh) return;
  svg.replaceWith(fresh);
  if (state.sel === 'arrow:' + a.id){
    const ln = fresh.querySelector(`.lf-arrow-line[data-arid="${a.id}"]`);
    if (ln) ln.classList.add('selected');
  }
}

/* Highlight rings: an outlined oval that draws the eye to one feature (the
   madreporite, a tube foot). Clicked by their outline, so what's inside them
   stays selectable. */
function renderRings(root, slide, opts){
  const rings = slide.rings || [];
  if (!rings.length) return;
  let hit = '';
  rings.forEach(r => {
    const node = el('div', 'lf-ring', `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;`
      + `border:${r.width || 5}px ${r.dash ? 'dashed' : 'solid'} ${r.color || '#ffffff'};`);
    node.dataset.sel = 'ring:' + r.id;
    if (r.click) node.dataset.click = r.click;
    root.appendChild(node);
    hit += `<ellipse class="lf-ring-hit" data-ringid="${r.id}" cx="${r.x + r.w / 2}" cy="${r.y + r.h / 2}" rx="${r.w / 2}" ry="${r.h / 2}"/>`;
  });
  if (opts.editor) root.appendChild(svgEl(hit, 'lf-rings-hit'));
}

/* Lecture-bundle marks drawn over the slide: dashed or solid lines, brackets, and a
   big X that crosses something out. Each is its own layer so it can appear on a click. */
function renderMarks(root, slide, opts = {}){
  for (const mk of slide.marks || []){
    const col = mk.color || '#ffffff', w = mk.width || 3;
    let body = '';
    if (mk.kind === 'line'){
      body = `<line x1="${mk.x1}" y1="${mk.y1}" x2="${mk.x2}" y2="${mk.y2}" stroke="${col}" stroke-width="${w}" stroke-linecap="round"`
        + (mk.dash ? ` stroke-dasharray="${w * 3.2} ${w * 2.6}"` : '') + '/>';
    } else if (mk.kind === 'cross'){
      const ix = mk.w * 0.1, iy = mk.h * 0.1;
      const x1 = mk.x + ix, y1 = mk.y + iy, x2 = mk.x + mk.w - ix, y2 = mk.y + mk.h - iy;
      const seg = (c, sw) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${sw}" stroke-linecap="round"/>`
        + `<line x1="${x2}" y1="${y1}" x2="${x1}" y2="${y2}" stroke="${c}" stroke-width="${sw}" stroke-linecap="round"/>`;
      body = seg('#ffffff', w + 5) + seg(col, w);
    } else if (mk.kind === 'bracket'){
      const t = Math.max(10, Math.min(22, (mk.side === 'left' || mk.side === 'right' ? mk.w : mk.h) || 14));
      let d;
      if (mk.side === 'right') d = `M${mk.x} ${mk.y} L${mk.x + t} ${mk.y} L${mk.x + t} ${mk.y + mk.h} L${mk.x} ${mk.y + mk.h}`;
      else if (mk.side === 'top') d = `M${mk.x} ${mk.y + t} L${mk.x} ${mk.y} L${mk.x + mk.w} ${mk.y} L${mk.x + mk.w} ${mk.y + t}`;
      else if (mk.side === 'bottom') d = `M${mk.x} ${mk.y} L${mk.x} ${mk.y + t} L${mk.x + mk.w} ${mk.y + t} L${mk.x + mk.w} ${mk.y}`;
      else d = `M${mk.x + t} ${mk.y} L${mk.x} ${mk.y} L${mk.x} ${mk.y + mk.h} L${mk.x + t} ${mk.y + mk.h}`;
      body = `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
      if (mk.label){
        const lab = escHTML(mk.label);
        const lp = bracketLabelPos(mk, t);
        body += `<text x="${lp.x}" y="${lp.y}" fill="${col}" font-size="17" font-weight="600" font-style="italic" text-anchor="${lp.anchor}"`
          + (lp.rotate ? ` transform="rotate(-90 ${lp.x} ${lp.y})"` : '') + ` font-family="Georgia, serif">${lab}</text>`;
      }
    }
    if (!body) continue;
    // editor: an invisible wide stroke over the same shape makes it clickable (select, Delete)
    if (opts.editor) body += body.replace(/<text[\s\S]*?<\/text>/g, '').replace(/stroke="[^"]*"/g, '').replace(/stroke-width="[^"]*"/g, '').replace(/stroke-dasharray="[^"]*"/g, '')
      .replace(/<(line|path)\b/g, '<$1 class="lf-mark-hit"');
    const svg = svgEl(body, 'lf-mark');
    svg.style.zIndex = 46;
    svg.style.pointerEvents = 'none';
    if (opts.editor && mk.id) svg.dataset.sel = 'mark:' + mk.id;
    if (mk.click) svg.dataset.click = mk.click;
    root.appendChild(svg);
  }
}
function bracketLabelPos(mk, t){
  if (mk.side === 'top') return { x: mk.x + mk.w / 2, y: mk.y - 10, anchor: 'middle' };
  if (mk.side === 'bottom') return { x: mk.x + mk.w / 2, y: mk.y + t + 22, anchor: 'middle' };
  if (mk.side === 'right') return { x: mk.x + t + 24, y: mk.y + mk.h / 2, anchor: 'middle', rotate: true };
  return { x: mk.x - 12, y: mk.y + mk.h / 2, anchor: 'middle', rotate: true };
}
function deckFrameTop(){ return state.deck && state.deck.frame ? 22 : 10; }
/* the running anchor: a small eyebrow line above the headline (it replaces the accent rule), kept on every slide of its range */
function anchorPos(slide){
  const hb = (slide.boxes && slide.boxes.headline) || {};
  const quoteLike = slide.type !== 'content' || effContentLayout(slide) === 'quote';
  if (quoteLike) return { x: 80, y: 24 };
  const L = contentLayout(slide);
  const hx = hb.x != null ? hb.x : L.headline.x, hy = hb.y != null ? hb.y : L.headline.y;
  return { x: hx, y: Math.max(deckFrameTop(), hy - 18) };
}
function renderAnchor(root, slide, deck, pal, dark){
  if (!slide.anchor) return;
  const own = deck.look && slide.look && slide.look.anchor, p = own || anchorPos(slide);
  const node = el('div', 'lf-runanchor', `position:absolute;left:${p.x}px;top:${p.y}px;max-width:760px;z-index:7;`
    + `font-size:13px;font-weight:600;letter-spacing:.4px;line-height:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`
    + `color:${dark ? pal.accent2 : (pal.accentInk || pal.accent)};opacity:.9;font-style:italic;`);
  if (arrangeKind(slide) === 'center') Object.assign(node.style, { width: slide.boxes.headline.w + 'px', maxWidth: 'none', textAlign: 'center' });
  if (own) Object.assign(node.style, { width: own.w + 'px', maxWidth: 'none', whiteSpace: 'normal', fontSize: '17px', lineHeight: '21px', letterSpacing: '0', opacity: 1, fontStyle: 'normal' });
  setMathContent(node, slide.anchor);
  root.appendChild(node);
}
/* what an arrangement draws besides the words and the photo: the closing line's panel, the story's line and dots */
const panelFill = (pal, dark) => dark ? 'rgba(255,255,255,.08)' : pal.darkBg;
function pathDots(slide){
  const bl = (slide.blocks || []).filter(b => !isExampleBlock(b)).sort((a, b) => a.x - b.x);
  return bl.map(b => ({ x: b.x, y: b.y - 30, click: b.click }));
}
function renderArrDecor(root, slide, pal, dark){
  const a = slide.arr;
  if (a.kind === 'idea' && a.panel && slide.callout){
    root.classList.add('arr-idea');
    root.appendChild(el('div', 'lf-ideapanel', `position:absolute;left:${a.panel.x}px;top:${a.panel.y}px;width:${a.panel.w}px;height:${a.panel.h}px;z-index:2;background:${panelFill(pal, dark)};`));
  } else if (a.kind === 'path'){
    const d = pathDots(slide);
    if (!d.length) return;
    root.appendChild(el('div', 'lf-pathline', `position:absolute;left:${d[0].x + 13}px;top:${d[0].y - 2}px;width:${1200 - d[0].x - 13}px;height:3px;z-index:3;background:var(--lf-accent);`));
    for (const p of d){
      const n = el('div', 'lf-pathdot', `position:absolute;left:${p.x}px;top:${p.y - 13}px;width:26px;height:26px;border-radius:50%;box-sizing:border-box;border:6px solid var(--lf-accent);background:${dark ? pal.darkSolid || '#101828' : '#ffffff'};z-index:4;`);
      if (p.click) n.dataset.click = p.click;
      root.appendChild(n);
    }
  }
}
/* beside an edge photo the thin frame goes round the text side only */
function edgeFrameCss(slide){
  const e = edgePhoto(slide), band = wrapBand(slide), sh = slide.arr && slide.images.find(m => m.edge && !m.cutout && (m.shape === 'slant' || m.shape === 'circle'));
  if (sh) return `clip-path:path(evenodd,'M-4 -4H1300V740H-4Z${shapePath(sh.shape, sh.w, sh.h, 0, sh.x - 16, sh.y - 16)}');`;
  if (band){ const a = band.y - 18, b = a + band.h, m = `linear-gradient(#000 ${a}px,transparent ${a}px,transparent ${b}px,#000 ${b}px)`; return `-webkit-mask-image:${m};mask-image:${m};`; }
  return !e ? '' : e.left ? `left:${e.left}px;border-left:none;border-radius:0 8px 8px 0;` : `top:${e.top}px;border-top:none;border-radius:0 0 8px 8px;`;
}
function renderFooter(root, slide, deck, pal, dark, opts){
  const edgeL = deck.look && slide.look && slide.look.foot ? slide.look.foot - 26 : (edgePhoto(slide) || {}).left || 0;
  const i = opts.index ?? deck.slides.indexOf(slide);
  const n = opts.total ?? deck.slides.length;
  root.appendChild(el('div', 'lf-footer', edgeL ? `left:${edgeL + 26}px;` : '', `${i + 1} / ${n}`));

  const attrs = [];
  for (const im of slide.images){
    if (im.attr && im.attr.author){
      const line = `${im.attr.author} / ${im.attr.sourceName}` + (im.attr.license ? ` (${im.attr.license})` : '');
      if (!attrs.includes(line)) attrs.push(line);
    }
  }
  if (attrs.length){
    root.appendChild(el('div', 'lf-credit', edgeL ? `left:${edgeL + 84}px;` : '',
      (attrs.length > 1 ? 'Photos: ' : 'Photo: ') + attrs.join(' · ')));
  }

  const acc = dark ? pal.accent : pal.accentInk;
  const flow = (i === n - 1)
    ? svgFlow(`<rect x="34" y="3" width="9" height="9" fill="${acc}"/>`)
    : svgFlow(`<path d="M2 7.5 H36 M28 1.5 L37 7.5 L28 13.5" fill="none" stroke="${acc}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`);
  root.appendChild(flow);
}
function svgFlow(inner){
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('viewBox', '0 0 46 15');
  s.setAttribute('width', '46'); s.setAttribute('height', '15');
  s.setAttribute('class', 'lf-flow');
  s.innerHTML = inner;
  return s;
}

/* credits pseudo-slide for exports */
function collectAttributions(deck){
  const lines = [];
  deck.slides.forEach((s, i) => {
    for (const im of s.images){
      if (im.attr && im.attr.author){
        lines.push({ slide: i + 1, ...im.attr });
      }
    }
  });
  return lines;
}
function renderCreditsSlide(deck){
  const attrs = collectAttributions(deck);
  if (!attrs.length) return null;
  const pal = palette(deck);
  const bg = deck.background;
  const root = el('div', 'slide dark' + (bg && bg.src ? ' has-bg' : ''));
  root.style.background = pal.darkBg;
  root.style.setProperty('--lf-accent', pal.accent);
  if (bg && bg.src){
    const img = el('img', 'lf-bg');
    img.src = bg.src; img.alt = '';
    img.style.filter = `blur(${bg.blur || 0}px)`;
    root.appendChild(img);
    root.appendChild(el('div', 'lf-bgscrim', `background:${hexA(pal.darkSolid, 0.55)};`));
  }
  root.appendChild(motifSVG(pal, true));
  root.appendChild(el('div', '', `position:absolute;left:96px;top:74px;width:54px;height:5px;border-radius:3px;background:${pal.accent};z-index:5;`));
  root.appendChild(el('div', 'serif', 'position:absolute;left:96px;top:90px;font-size:44px;font-weight:600;z-index:5;', 'Image credits'));
  const list = el('div', '', 'position:absolute;left:96px;top:180px;right:96px;bottom:60px;overflow:hidden;z-index:5;font-size:16px;line-height:1.5;opacity:.88;');
  for (const a of attrs.slice(0, 16)){
    list.appendChild(el('div', '', 'margin-bottom:10px;',
      `Slide ${a.slide} — ${a.author} · ${a.sourceName} · ${a.license}` + (a.pageUrl ? ` · ${a.pageUrl}` : '')));
  }
  if (attrs.length > 16) list.appendChild(el('div', '', 'opacity:.6;', `…and ${attrs.length - 16} more`));
  root.appendChild(list);
  if (deck.frame) root.appendChild(el('div', 'lf-frame'));
  return root;
}

/* ================= editor: canvas, selection, drag ================= */

function fitCanvas(){
  const wrap = $('#canvas-wrap');
  if (!wrap) return;
  const availW = wrap.clientWidth - 36, availH = wrap.clientHeight - 36;
  const baseScale = Math.max(0.1, Math.min(availW / SLIDE_W, availH / SLIDE_H));
  viewScale = baseScale * userZoom;
  const sc = $('#canvas-scale');
  sc.style.width = (SLIDE_W * viewScale) + 'px';
  sc.style.height = (SLIDE_H * viewScale) + 'px';
  $('#canvas').style.transform = `scale(${viewScale})`;
}

function renderEditor(){
  const c = $('#canvas');
  c.innerHTML = '';
  const s = cur();
  if (!s) return;
  const node = renderSlide(s, state.deck, { editor: true, index: state.cur, total: state.deck.slides.length });
  c.appendChild(node);
  wireSlideEditing(node, s);
  applySelection(node);
}

/* resolve the current selection (a string like 'img:ID' / 'ann:ID' / 'box:KEY')
   to the object whose geometry we read & write */
function selInfo(slide, sel){
  if (!sel) return null;
  if (sel.startsWith('img:')){
    const obj = slide.images.find(x => x.id === sel.slice(4));
    return obj && { type: 'img', obj, isImg: true };
  }
  if (sel.startsWith('ann:')){
    const obj = slide.annotations.find(x => x.id === sel.slice(4));
    return obj && { type: 'ann', obj, isText: true };
  }
  if (sel.startsWith('text:')){
    const obj = (slide.texts || []).find(x => x.id === sel.slice(5));
    return obj && { type: 'text', obj, isText: true };
  }
  if (sel.startsWith('overlay:')){
    const obj = (state.deck && state.deck.overlays || []).find(x => x.id === sel.slice(8));
    return obj && { type: 'overlay', obj, isText: true };
  }
  if (sel.startsWith('ring:')){
    const obj = (slide.rings || []).find(x => x.id === sel.slice(5));
    return obj && { type: 'ring', obj, isShape: true };
  }
  if (sel.startsWith('arrow:')){
    const obj = (slide.arrows || []).find(x => x.id === sel.slice(6));
    return obj && { type: 'arrow', obj, isArrow: true };
  }
  if (sel.startsWith('block:')){
    const obj = (slide.blocks || []).find(x => x.id === sel.slice(6));
    return obj && { type: 'block', obj, isText: true };
  }
  if (sel.startsWith('mark:')){
    const obj = (slide.marks || []).find(x => x.id === sel.slice(5));
    return obj && { type: 'mark', obj, isMark: true };
  }
  if (sel.startsWith('leader:')){
    const obj = (slide.blocks || []).find(x => x.id === sel.slice(7));
    return obj && obj.pointer && { type: 'leader', obj, isMark: true };
  }
  if (sel.startsWith('box:')){
    slide.boxes = slide.boxes || {};
    const key = sel.slice(4);
    const obj = slide.boxes[key] || (slide.boxes[key] = {});
    return { type: 'box', key, obj, isText: true, isFig: key === 'fig' };
  }
  return null;
}

const HANDLE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
function addHandles(node){
  if (node.querySelector('.lf-h')) return;
  for (const dir of HANDLE_DIRS){
    const h = el('div', 'lf-h lf-h-' + dir);
    h.dataset.dir = dir;
    node.appendChild(h);
  }
}

function applySelection(root){
  root.querySelectorAll('.lf-mark.selected').forEach(n => n.classList.remove('selected'));
  root.querySelectorAll('.lf-box.selected,.lf-block.selected,.lf-img.selected,.lf-ring.selected,.group-sel').forEach(n => {
    n.classList.remove('selected', 'group-sel');
    n.querySelectorAll('.lf-h').forEach(h => h.remove());
  });
  root.querySelectorAll('.lf-arrow-line.selected').forEach(n => n.classList.remove('selected'));
  root.querySelector('.lf-group-box')?.remove();

  let info = null, selNode = null, group = null;
  if (state.selMulti.length >= 2){
    group = state.selMulti.map(sel => {
      const n = root.querySelector(`[data-sel="${sel}"]`);
      const i = selInfo(cur(), sel);
      return (n && i) ? { sel, node: n, info: i } : null;
    }).filter(Boolean);
    if (group.length >= 2){
      group.forEach(g => g.node.classList.add('selected', 'group-sel'));
      renderGroupBox(root, group);
    } else {
      group = null;
      state.selMulti = [];
    }
  }
  if (!group && state.sel){
    selNode = root.querySelector(`[data-sel="${state.sel}"]`);
    if (selNode){
      info = selInfo(cur(), state.sel);
      if (info && info.type === 'arrow'){
        // arrows highlight their visible line; their endpoint dots are the handles
        const ln = root.querySelector(`.lf-arrow-line[data-arid="${info.obj.id}"]`);
        if (ln) ln.classList.add('selected');
      } else if (info && info.isMark){
        selNode.classList.add('selected');   // lines and pointers: highlight only; Delete removes them
      } else {
        selNode.classList.add('selected');
        addHandles(selNode);
      }
    }
    else state.sel = null;
  }

  const tools = $('#sel-tools');
  tools.hidden = !(group || info);
  const isImg = !group && info && info.isImg;
  const isArrow = !group && info && info.type === 'arrow';
  const isText = group ? group.every(g => g.info.isText) : !!(info && info.isText);
  $('#sel-cutout').disabled = !isImg;
  $('#sel-backing').disabled = !isImg;
  $('#sel-alt').disabled = !isImg;
  $('#sel-front').disabled = $('#sel-back').disabled = !isImg;
  const align = (!group && isText) ? (info.obj.align || 'left') : null;
  ['left', 'center', 'right'].forEach(a => {
    const btn = $('#sel-align-' + a);
    btn.disabled = !isText;
    btn.classList.toggle('active', align === a);
  });

  const colorInput = $('#sel-color'), colorReset = $('#sel-color-reset');
  const bgInput = $('#sel-bg'), bgClear = $('#sel-bg-clear');
  // text colour applies to text & arrows; background fill only to text
  const isShape = !group && info && info.isShape;
  colorInput.disabled = colorReset.disabled = !(isText || isArrow || isShape);
  bgInput.disabled = bgClear.disabled = !isText;
  if (isText){
    const refObj = group ? group[0].info.obj : info.obj;
    const refNode = group ? group[0].node : selNode;
    if (document.activeElement !== colorInput)
      colorInput.value = refObj.color || rgbToHex(getComputedStyle(refNode).color);
    if (document.activeElement !== bgInput)
      bgInput.value = refObj.bg || '#ffffff';
  } else if (isArrow){
    if (document.activeElement !== colorInput)
      colorInput.value = info.obj.color || (info.obj.style === 'story' ? '#ffffff' : arrowDefaultColor(cur()));
  } else if (isShape){
    if (document.activeElement !== colorInput) colorInput.value = info.obj.color || '#ffffff';
  }
  // arrow style: plain line or the outlined "story" arrow
  const arrowSel = $('#sel-arrow-style');
  arrowSel.hidden = !isArrow;
  if (isArrow) arrowSel.value = info.obj.style === 'story' ? 'story' : 'line';

  // recurring-overlay scope selector (which slides the element appears on)
  const scopeSel = $('#sel-scope');
  const isOverlay = !group && info && info.type === 'overlay';
  scopeSel.hidden = !isOverlay;
  if (isOverlay) scopeSel.value = info.obj.scope || 'all';

  // chip toggle (Annotated figure labels & takeaway banner: dark/beige fill)
  const s2 = cur();
  const L2 = (!group && info && s2 && s2.type === 'content') ? contentLayout(s2) : null;
  const isChippable = !group && info && L2 && L2.annStyle === 'label'
    && (info.type === 'ann' || (info.type === 'box' && info.key === 'callout' && L2.callout && L2.callout.banner));
  $('#sel-chip').disabled = !isChippable;
  $('#sel-chip').classList.toggle('active', isChippable && (info.obj.chip === 'light' || info.obj.chip === 'plain'));

  // image role: organism (cut out) / place (oval) / evidence (framed) / plain photo
  const roleSel = $('#sel-role');
  roleSel.hidden = !isImg;
  if (isImg) roleSel.value = imageRole(info.obj);

  // truncate: available when a single annotation on a label-style layout is selected
  const isTrunc = !group && info && info.type === 'ann' && L2 && L2.annStyle === 'label';
  $('#sel-truncate').disabled = !isTrunc;
  $('#sel-truncate').classList.toggle('active', truncateMode);

  // split: available when a truncated label still has a hidden tail to promote
  let canSplit = false;
  if (isTrunc){
    const w = annTruncSource(info.obj).split(/\s+/).filter(Boolean);
    const k = annKeptSet(info.obj, w);
    let last = -1; k.forEach(i => { if (i > last) last = i; });
    canSplit = last < w.length - 1;
  }
  $('#sel-split').disabled = !canSplit;

  updateAnchorHandle(root, cur());
}

/* bounding box + 8 scale handles around every member of a multi-selection;
   dragging a member moves the whole group, dragging a handle scales it */
function renderGroupBox(root, group){
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  group.forEach(g => {
    const n = g.node;
    x0 = Math.min(x0, n.offsetLeft); y0 = Math.min(y0, n.offsetTop);
    x1 = Math.max(x1, n.offsetLeft + n.offsetWidth); y1 = Math.max(y1, n.offsetTop + n.offsetHeight);
  });
  const box = el('div', 'lf-group-box', `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px;`);
  addHandles(box);
  root.appendChild(box);
}

/* toggle membership of `sel` in the current selection set (shift-click) */
function toggleMultiSel(sel){
  const set = state.selMulti.length ? state.selMulti.slice() : (state.sel ? [state.sel] : []);
  const idx = set.indexOf(sel);
  if (idx >= 0) set.splice(idx, 1);
  else set.push(sel);
  if (set.length >= 2){ state.sel = null; state.selMulti = set; }
  else if (set.length === 1){ state.sel = set[0]; state.selMulti = []; }
  else { state.sel = null; state.selMulti = []; }
  const root = $('#canvas .slide');
  if (root) applySelection(root);
}

/* resolved selection info for the current single or group selection */
function selectedInfos(slide){
  if (state.selMulti.length >= 2) return state.selMulti.map(sel => selInfo(slide, sel)).filter(Boolean);
  if (state.sel){ const i = selInfo(slide, state.sel); return i ? [i] : []; }
  return [];
}

/* When an annotation is selected on a connector layout that has an image,
   show a draggable dot on the photo. Dragging pins the label's leader line to
   that exact feature (a.anchor, normalized to the figure box); double-click
   clears it back to the automatic figure-edge target. */
function updateAnchorHandle(root, slide){
  root.querySelector('.lf-anchor')?.remove();
  if (!slide || !state.sel || !state.sel.startsWith('ann:')) return;
  if (!slide.images.length) return;
  const L = contentLayout(slide);
  if (!L.connectors || !arrowColor(state.deck)) return;   // pins only matter when arrows are on
  const ann = slide.annotations.find(a => ('ann:' + a.id) === state.sel);
  if (!ann) return;
  const node = root.querySelector(`[data-sel="${state.sel}"]`);
  if (!node) return;

  const fig = figRectOf(slide);
  const pos = { x: parseFloat(node.style.left), y: parseFloat(node.style.top) };
  const { t } = annLeader(fig, ann, pos, node.offsetWidth || ANN_W, node.offsetHeight || 40);

  const dot = el('div', 'lf-anchor' + (ann.anchor ? ' pinned' : ''));
  dot.style.left = t.x + 'px';
  dot.style.top = t.y + 'px';
  dot.title = ann.anchor ? 'Drag to move the pin · double-click to unpin' : 'Drag onto the part of the image this label points to';
  dot.addEventListener('pointerdown', e => {
    e.stopPropagation(); e.preventDefault();
    checkpoint();
    dot.setPointerCapture(e.pointerId);
    const f = figRectOf(slide);
    const move = ev => {
      const r = root.getBoundingClientRect();
      const px = (ev.clientX - r.left) / viewScale, py = (ev.clientY - r.top) / viewScale;
      ann.anchor = {
        x: clamp((px - f.x) / (f.w || 1), 0, 1),
        y: clamp((py - f.y) / (f.h || 1), 0, 1),
      };
      dot.classList.add('pinned');
      dot.style.left = clamp(px, f.x, f.x + f.w) + 'px';
      dot.style.top = clamp(py, f.y, f.y + f.h) + 'px';
      drawConnectors(root, slide, arrowColor(state.deck));
    };
    const up = () => {
      dot.removeEventListener('pointermove', move);
      dot.removeEventListener('pointerup', up);
      commitChange();
    };
    dot.addEventListener('pointermove', move);
    dot.addEventListener('pointerup', up);
  });
  dot.addEventListener('dblclick', e => {
    e.stopPropagation();
    if (!ann.anchor) return;
    checkpoint();
    delete ann.anchor;
    drawConnectors(root, slide, arrowColor(state.deck));
    updateAnchorHandle(root, slide);
    commitChange();
  });
  root.appendChild(dot);
}

function setSel(sel){
  if (!sel && truncateMode){ truncateMode = false; state.sel = null; state.selMulti = []; renderEditor(); return; }
  state.sel = sel;
  state.selMulti = [];
  const root = $('#canvas .slide');
  if (root) applySelection(root);
}

function wireSlideEditing(root, slide){
  const pal = palette(state.deck);
  const accLine = isDark(slide) ? pal.accent : pal.accentInk;

  root.addEventListener('pointerdown', e => {
    // truncate mode: click a word = truncate tail there; drag across words = cut/restore that span
    if (truncateMode){
      const cw = e.target.closest('.lf-cut-word');
      if (cw){
        e.preventDefault(); e.stopPropagation();
        const annNode = cw.closest('[data-sel^="ann:"]');
        const a = annNode && slide.annotations.find(x => ('ann:' + x.id) === annNode.dataset.sel);
        if (a) startWordDrag(e, slide, a, annNode, +cw.dataset.cut);
        return;
      }
    }
    const handle = e.target.closest('.lf-h');
    if (handle){
      const groupBox = handle.closest('.lf-group-box');
      if (groupBox && state.selMulti.length >= 2){
        startGroupResize(e, handle.dataset.dir, slide, root, accLine);
        return;
      }
      const node = handle.closest('[data-sel]');
      const info = selInfo(slide, node && node.dataset.sel);
      if (info) startResize(e, handle.dataset.dir, node, slide, info, root, accLine);
      return;
    }
    // free arrows: endpoint dot re-aims one end; body drag moves the whole arrow
    const arEnd = e.target.closest('.lf-arrow-end');
    if (arEnd){
      const a = (slide.arrows || []).find(x => x.id === arEnd.dataset.arid);
      if (a){ setSel('arrow:' + a.id); startArrowEndDrag(e, slide, a, arEnd.dataset.end, root); }
      return;
    }
    const ringHit = e.target.closest('.lf-ring-hit');
    if (ringHit){
      const sel = 'ring:' + ringHit.dataset.ringid;
      const ringNode = root.querySelector(`[data-sel="${sel}"]`);
      const info = selInfo(slide, sel);
      if (ringNode && info){ e.preventDefault(); setSel(sel); startMove(e, ringNode, slide, info, root, accLine); }
      return;
    }
    const arHit = e.target.closest('.lf-arrow-hit');
    if (arHit){
      const a = (slide.arrows || []).find(x => x.id === arHit.dataset.arid);
      if (a){ setSel('arrow:' + a.id); startArrowMove(e, slide, a, root); }
      return;
    }
    const node = e.target.closest('[data-sel]');
    if (!node){
      if (!e.target.closest('[contenteditable="true"],[contenteditable="plaintext-only"]')) setSel(null);
      return;
    }
    // already editing this element's text → let the caret work
    if (document.activeElement && node.contains(document.activeElement) && document.activeElement.isContentEditable) return;
    e.preventDefault();
    if (e.shiftKey){ toggleMultiSel(node.dataset.sel); return; }
    if (state.selMulti.length >= 2 && state.selMulti.includes(node.dataset.sel)){
      startGroupMove(e, slide, root, accLine);
      return;
    }
    setSel(node.dataset.sel);
    const info = selInfo(slide, node.dataset.sel);
    if (info && !info.isMark) startMove(e, node, slide, info, root, accLine);
  });

  // double-click any editable text to edit in place
  root.addEventListener('dblclick', e => {
    // pointer capture from the preceding selection click can retarget the
    // synthetic dblclick to the outer movable box rather than the text node
    // under the cursor, so resolve the real element at this point first —
    // but fall back to e.target if that point lands in a gap between inline
    // text/math nodes (e.g. a tightly-fit single-line headline)
    const real = document.elementFromPoint(e.clientX, e.clientY) || e.target;
    const ed = real.closest('[data-edit]') || e.target.closest('[data-edit]');
    if (!ed) return;
    // a field showing typeset math displays rendered KaTeX markup, not the
    // $...$ source — swap back to the raw source so it's what gets edited
    if (ed.dataset.mathRaw != null) ed.textContent = ed.dataset.mathRaw;
    try { ed.contentEditable = 'plaintext-only'; } catch (err) { ed.contentEditable = 'true'; }
    ed.focus();
    const r = document.createRange(); r.selectNodeContents(ed);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  });

  root.addEventListener('focusin', e => {
    const ed = e.target.closest ? e.target.closest('[data-edit]') : null;
    if (ed && ed.isContentEditable) checkpoint();
  });
  root.addEventListener('focusout', e => {
    const ed = e.target.closest ? e.target.closest('[data-edit]') : null;
    if (!ed || !ed.isContentEditable) return;
    const val = ed.textContent.trim();
    applyEdit(slide, ed.dataset.edit, val);
    ed.contentEditable = 'false';
    const eb = /^blockh:/.test(ed.dataset.edit) && (slide.blocks || []).find(x => x.id === ed.dataset.edit.slice(7));
    if (eb && !isExampleBlock(eb)){
      const c = blockColors(eb.style === 'step' || eb.flowed ? 'ochre' : eb.accent, pal, isDark(slide));
      fillBlockHead(ed, eb, c);
    } else setMathContent(ed, val);
    drawConnectors(root, slide, arrowColor(state.deck));
    updateAnchorHandle(root, slide);
    refreshRailThumb(state.cur);
    save();
  });
  root.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.shiftKey || !e.target.isContentEditable) return;
    const ed = e.target;
    const key = ed.dataset.edit || '';
    const isAnn = key.startsWith('ann:') || key.startsWith('annfull:');
    if (!isAnn){ e.preventDefault(); ed.blur(); return; }   // other fields: Enter commits, as before
    // annotation labels: single Enter commits; a quick second Enter splits at the caret
    e.preventDefault();
    const now = Date.now();
    if (ed._lastEnter && now - ed._lastEnter < 450){
      ed._lastEnter = 0;
      clearTimeout(ed._enterTimer);
      splitAnnAtCaret(slide, ed, root);
      return;
    }
    ed._lastEnter = now;
    clearTimeout(ed._enterTimer);
    ed._enterTimer = setTimeout(() => { ed._lastEnter = 0; if (ed.isContentEditable) ed.blur(); }, 450);
  });
}

/* character offset of the caret within an editable element */
function caretOffset(el){
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  const pre = range.cloneRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.endContainer, range.endOffset);
  return pre.toString().length;
}

/* split a label at the caret: text before stays, text after becomes a new
   follow-up label revealed right after this one in present mode */
function splitAnnAtCaret(slide, ed, root){
  const key = ed.dataset.edit;
  const id = key.split(':')[1];
  const a = slide.annotations.find(x => x.id === id);
  const full = ed.textContent;
  const off = caretOffset(ed);
  const before = off == null ? full.trim() : full.slice(0, off).trim();
  const after  = off == null ? '' : full.slice(off).trim();
  ed.contentEditable = 'false';   // stop the focusout handler from re-applying the old text
  if (!a || !before || !after){ if (a) applyEdit(slide, key, before || full.trim()); renderEditor(); return; }
  checkpoint();
  const node = ed.closest('[data-sel^="ann:"]');
  applyEdit(slide, key, before);
  a.orig = before;                // the kept part is now this label's complete text
  const child = {
    id: uid(), text: shortenPoint(after), full: after, orig: after,
    x: a.x, y: a.y, w: a.w, fs: a.fs, align: a.align, color: a.color, bg: a.bg,
    chip: a.chip, splitOf: a.id,
  };
  if (node){
    if (a.x == null) a.x = Math.round(node.offsetLeft);
    if (a.y == null) a.y = Math.round(node.offsetTop);
    child.x = Math.round(node.offsetLeft);
    child.y = Math.min(Math.round(node.offsetTop + node.offsetHeight + 10), SLIDE_H - 40);
  }
  const idx = slide.annotations.findIndex(x => x.id === a.id);
  slide.annotations.splice(idx + 1, 0, child);
  save();
  state.sel = 'ann:' + child.id;
  renderEditor();
  toast('Split into a follow-up label — it reveals right after this one in present mode');
}

function startMove(e, node, slide, info, root, accLine){
  const sx = e.clientX, sy = e.clientY;
  const ox = node.offsetLeft, oy = node.offsetTop;
  let moved = false;
  node.setPointerCapture(e.pointerId);
  // on a scene slide, an image's label travels with it
  const riders = [];
  if (info.isImg && isFillLayout(slide)){
    slide.annotations.forEach((a, i) => {
      if (labelAnchor(slide, a, i) !== info.obj) return;
      const n = root.querySelector(`[data-sel="ann:${a.id}"]`);
      if (n) riders.push({ a, n, x0: n.offsetLeft, y0: n.offsetTop, ax: a.x, ay: a.y });
    });
  }
  const move = ev => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
    if (!moved){ checkpoint(); moved = true; }
    const nx = Math.round(clamp(ox + (ev.clientX - sx) / viewScale, -300, SLIDE_W - 30));
    const ny = Math.round(clamp(oy + (ev.clientY - sy) / viewScale, -200, SLIDE_H - 20));
    node.style.left = nx + 'px'; node.style.top = ny + 'px';
    Object.assign(info.obj, { x: nx, y: ny });
    for (const r of riders){
      r.n.style.left = (r.x0 + nx - ox) + 'px'; r.n.style.top = (r.y0 + ny - oy) + 'px';
      if (r.ax != null){ r.a.x = r.ax + nx - ox; r.a.y = r.ay + ny - oy; }   // hand-placed labels keep their offset
    }
    drawConnectors(root, slide, arrowColor(state.deck));
    updateAnchorHandle(root, slide);
  };
  const up = () => {
    node.removeEventListener('pointermove', move);
    node.removeEventListener('pointerup', up);
    if (moved){ commitChange(); if (info.type === 'block' && info.obj.pointer) renderEditor(); }
    else if (info.isFig){ seedQueryFromText(slide.figure || slide.headline || ''); lastAutoQuery = null; runImageSearch(); }
  };
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', up);
}

function startResize(e, dir, node, slide, info, root, accLine){
  e.stopPropagation(); e.preventDefault();
  checkpoint();
  const sx = e.clientX, sy = e.clientY;
  const x0 = node.offsetLeft, y0 = node.offsetTop, w0 = node.offsetWidth, h0 = node.offsetHeight;
  const fs0 = parseFloat(getComputedStyle(node).fontSize) || 20;
  const blk0 = info.type === 'block' ? { hfs: info.obj.hfs, bfs: info.obj.bfs } : {};
  const ratio = w0 / Math.max(1, h0);
  node.setPointerCapture(e.pointerId);
  const move = ev => {
    const dx = (ev.clientX - sx) / viewScale, dy = (ev.clientY - sy) / viewScale;
    let nx = x0, ny = y0, nw = w0, nh = h0;
    if (dir.includes('e')) nw = w0 + dx;
    if (dir.includes('w')){ nw = w0 - dx; nx = x0 + dx; }
    if (dir.includes('s')) nh = h0 + dy;
    if (dir.includes('n')){ nh = h0 - dy; ny = y0 + dy; }
    nw = Math.max(40, nw); nh = Math.max(22, nh);
    if (info.isImg || info.isShape){
      if (dir.length === 2 && info.isImg){ nh = nw / ratio; if (dir.includes('n')) ny = y0 + (h0 - nh); }
      node.style.left = Math.round(nx) + 'px'; node.style.top = Math.round(ny) + 'px';
      node.style.width = Math.round(nw) + 'px'; node.style.height = Math.round(nh) + 'px';
      Object.assign(info.obj, { x: Math.round(nx), y: Math.round(ny), w: Math.round(nw), h: Math.round(nh) });
    } else {
      const patch = { x: Math.round(nx), y: Math.round(ny), w: Math.round(nw) };
      node.style.left = patch.x + 'px'; node.style.top = patch.y + 'px'; node.style.width = patch.w + 'px';
      node.style.maxWidth = 'none'; // let user override CSS max-width on chips
      // vertical / corner drags rescale the text
      if ((dir.includes('n') || dir.includes('s')) && info.type === 'block'){
        const f = nh / h0;
        if (blk0.hfs){ patch.hfs = clamp(Math.round(blk0.hfs * f), 8, 200); const hn = node.querySelector('.lf-block-h'); if (hn) hn.style.fontSize = patch.hfs + 'px'; }
        if (blk0.bfs){ patch.bfs = clamp(Math.round(blk0.bfs * f), 8, 200); const bn = node.querySelector('.lf-block-b'); if (bn) bn.style.fontSize = patch.bfs + 'px'; }
      } else if (dir.includes('n') || dir.includes('s')){
        const nfs = clamp(Math.round(fs0 * nh / h0), 8, 200);
        node.style.fontSize = nfs + 'px';
        patch.fs = nfs;
      }
      Object.assign(info.obj, patch);
    }
    drawConnectors(root, slide, arrowColor(state.deck));
  };
  const up = () => {
    node.removeEventListener('pointermove', move);
    node.removeEventListener('pointerup', up);
    commitChange();
    if (info.type === 'block'){ if (h0) info.obj.h = Math.round(node.offsetHeight); renderEditor(); }
  };
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', up);
}

/* drag any member of a multi-selection to move the whole group together */
function startGroupMove(e, slide, root, accLine){
  const sx = e.clientX, sy = e.clientY;
  const groupBox = root.querySelector('.lf-group-box');
  const gx0 = groupBox ? groupBox.offsetLeft : 0, gy0 = groupBox ? groupBox.offsetTop : 0;
  const members = state.selMulti.map(sel => {
    const node = root.querySelector(`[data-sel="${sel}"]`);
    const info = selInfo(slide, sel);
    return (node && info) ? { node, info, ox: node.offsetLeft, oy: node.offsetTop } : null;
  }).filter(Boolean);
  let moved = false;
  const target = e.target;
  target.setPointerCapture(e.pointerId);
  const move = ev => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
    if (!moved){ checkpoint(); moved = true; }
    const dx = (ev.clientX - sx) / viewScale, dy = (ev.clientY - sy) / viewScale;
    members.forEach(m => {
      const nx = Math.round(clamp(m.ox + dx, -300, SLIDE_W - 30));
      const ny = Math.round(clamp(m.oy + dy, -200, SLIDE_H - 20));
      m.node.style.left = nx + 'px'; m.node.style.top = ny + 'px';
      Object.assign(m.info.obj, { x: nx, y: ny });
    });
    if (groupBox){ groupBox.style.left = Math.round(gx0 + dx) + 'px'; groupBox.style.top = Math.round(gy0 + dy) + 'px'; }
    drawConnectors(root, slide, arrowColor(state.deck));
    updateAnchorHandle(root, slide);
  };
  const up = () => {
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', up);
    if (moved) commitChange();
  };
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', up);
}

/* drag a handle on the group bounding box to scale every selected element
   together (uniform proportional scale for corners, single-axis for edges);
   text elements rescale their font size along with their box */
function startGroupResize(e, dir, slide, root, accLine){
  e.stopPropagation(); e.preventDefault();
  checkpoint();
  const groupBox = root.querySelector('.lf-group-box');
  const sx = e.clientX, sy = e.clientY;
  const x0 = groupBox.offsetLeft, y0 = groupBox.offsetTop, w0 = groupBox.offsetWidth, h0 = groupBox.offsetHeight;
  const ratio = w0 / Math.max(1, h0);
  const members = state.selMulti.map(sel => {
    const node = root.querySelector(`[data-sel="${sel}"]`);
    const info = selInfo(slide, sel);
    if (!node || !info) return null;
    return {
      node, info,
      ox: node.offsetLeft, oy: node.offsetTop, ow: node.offsetWidth, oh: node.offsetHeight,
      fs0: parseFloat(getComputedStyle(node).fontSize) || 20,
    };
  }).filter(Boolean);
  groupBox.setPointerCapture(e.pointerId);
  const move = ev => {
    const dx = (ev.clientX - sx) / viewScale, dy = (ev.clientY - sy) / viewScale;
    let nx = x0, ny = y0, nw = w0, nh = h0;
    if (dir.includes('e')) nw = w0 + dx;
    if (dir.includes('w')){ nw = w0 - dx; nx = x0 + dx; }
    if (dir.includes('s')) nh = h0 + dy;
    if (dir.includes('n')){ nh = h0 - dy; ny = y0 + dy; }
    nw = Math.max(60, nw); nh = Math.max(40, nh);
    if (dir.length === 2){ nh = nw / ratio; if (dir.includes('n')) ny = y0 + (h0 - nh); }
    const scaleX = nw / w0, scaleY = nh / h0;
    members.forEach(m => {
      const relX = (m.ox - x0) / w0, relY = (m.oy - y0) / h0;
      const mx = Math.round(nx + relX * nw), my = Math.round(ny + relY * nh);
      m.node.style.left = mx + 'px'; m.node.style.top = my + 'px';
      const patch = { x: mx, y: my };
      if (m.info.isImg){
        const mw = Math.max(20, Math.round(m.ow * scaleX)), mh = Math.max(20, Math.round(m.oh * scaleY));
        m.node.style.width = mw + 'px'; m.node.style.height = mh + 'px';
        patch.w = mw; patch.h = mh;
      } else {
        const mw = Math.max(20, Math.round(m.ow * scaleX));
        m.node.style.width = mw + 'px'; patch.w = mw;
        if (dir.includes('n') || dir.includes('s') || dir.length === 2){
          const nfs = clamp(Math.round(m.fs0 * scaleY), 8, 200);
          m.node.style.fontSize = nfs + 'px';
          patch.fs = nfs;
        }
      }
      Object.assign(m.info.obj, patch);
    });
    groupBox.style.left = Math.round(nx) + 'px'; groupBox.style.top = Math.round(ny) + 'px';
    groupBox.style.width = Math.round(nw) + 'px'; groupBox.style.height = Math.round(nh) + 'px';
    drawConnectors(root, slide, arrowColor(state.deck));
  };
  const up = () => {
    groupBox.removeEventListener('pointermove', move);
    groupBox.removeEventListener('pointerup', up);
    commitChange();
  };
  groupBox.addEventListener('pointermove', move);
  groupBox.addEventListener('pointerup', up);
}

/* drag one endpoint of an arrow to re-aim it */
function startArrowEndDrag(e, slide, a, end, root){
  e.stopPropagation(); e.preventDefault();
  checkpoint();
  const rect = root.getBoundingClientRect();
  const move = ev => {
    const p = {
      x: Math.round(clamp((ev.clientX - rect.left) / viewScale, 0, SLIDE_W)),
      y: Math.round(clamp((ev.clientY - rect.top) / viewScale, 0, SLIDE_H)),
    };
    if (end === 'mid'){
      // the curve's midpoint sits halfway to the control point, so bend = 2 × the offset along the normal
      const mx = (a.from.x + a.to.x) / 2, my = (a.from.y + a.to.y) / 2;
      const dx = a.to.x - a.from.x, dy = a.to.y - a.from.y, len = Math.hypot(dx, dy) || 1;
      const b = Math.round(2 * ((p.x - mx) * (-dy / len) + (p.y - my) * (dx / len)));
      a.bend = Math.abs(b) < 8 ? 0 : b;                 // snap back to straight near the line
    } else a[end] = p;
    setArrowGeom(root.querySelector('.lf-arrows'), a);
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    commitChange();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

/* drag the body of an arrow to move both endpoints together */
function startArrowMove(e, slide, a, root){
  e.stopPropagation(); e.preventDefault();
  const svg = root.querySelector('.lf-arrows');
  const sx = e.clientX, sy = e.clientY;
  const f0 = { ...a.from }, t0 = { ...a.to };
  let moved = false;
  const move = ev => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
    if (!moved){ checkpoint(); moved = true; }
    const dx = (ev.clientX - sx) / viewScale, dy = (ev.clientY - sy) / viewScale;
    a.from = { x: Math.round(clamp(f0.x + dx, 0, SLIDE_W)), y: Math.round(clamp(f0.y + dy, 0, SLIDE_H)) };
    a.to   = { x: Math.round(clamp(t0.x + dx, 0, SLIDE_W)), y: Math.round(clamp(t0.y + dy, 0, SLIDE_H)) };
    setArrowGeom(root.querySelector('.lf-arrows'), a);
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    if (moved) commitChange();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function applyEdit(slide, key, val){
  if (key === 'headline')       slide.headline = val;
  else if (key === 'callout')   slide.callout = val;
  else if (key === 'roots')     slide.roots = val;
  else if (key === 'say')       slide.say = val.replace(/^\(\s*|\s*\)$/g, '');
  else if (key === 'presenter') state.deck.presenter = val;
  else if (key === 'date')      state.deck.date = val;
  else if (key.startsWith('blockh:') || key.startsWith('blockb:')){
    const b = (slide.blocks || []).find(x => x.id === key.slice(7));
    if (b){
      const head = key.startsWith('blockh:');
      // a step numeral and its text are separate spans on screen: keep the space between them
      b[head ? 'headline' : 'body'] = head && b.style === 'step' ? val.replace(/^(\d{1,3})(?=[A-Za-z])/, '$1 ') : val;
    }
  } else if (key.startsWith('text:')){
    const t = (slide.texts || []).find(x => x.id === key.slice(5));
    if (t) t.text = val;
  } else if (key.startsWith('overlay:')){
    const o = (state.deck.overlays || []).find(x => x.id === key.slice(8));
    if (o) o.text = val;
  } else if (key.startsWith('ann:')){
    const a = slide.annotations.find(x => x.id === key.slice(4));
    if (a) a.text = val;
  } else if (key.startsWith('annfull:')){
    const a = slide.annotations.find(x => x.id === key.slice(8));
    if (a) a.full = val;
  } else if (key.startsWith('tcell:')){
    const [, i, j] = key.split(':');
    const t = ensureTable(slide);
    if (t[+i] && j < t[+i].length){ t[+i][+j] = val; syncAnnsFromTable(slide); }
  }
}

function commitChange(){
  save();
  refreshRailThumb(state.cur);
}

function deleteOne(s, sel){
  const info = selInfo(s, sel);
  if (!info) return;
  if (info.type === 'img')       s.images = s.images.filter(i => ('img:' + i.id) !== sel);
  else if (info.type === 'ann')  s.annotations = s.annotations.filter(a => ('ann:' + a.id) !== sel);
  else if (info.type === 'text') s.texts = (s.texts || []).filter(t => ('text:' + t.id) !== sel);
  else if (info.type === 'overlay') state.deck.overlays = (state.deck.overlays || []).filter(o => ('overlay:' + o.id) !== sel);
  else if (info.type === 'arrow') s.arrows = (s.arrows || []).filter(a => ('arrow:' + a.id) !== sel);
  else if (info.type === 'ring')  s.rings = (s.rings || []).filter(r => ('ring:' + r.id) !== sel);
  else if (info.type === 'block') s.blocks = (s.blocks || []).filter(b => ('block:' + b.id) !== sel);
  else if (info.type === 'mark')  s.marks = (s.marks || []).filter(m => ('mark:' + m.id) !== sel);
  else if (info.type === 'leader') info.obj.pointer = null;
  else if (info.type === 'box')  { s.boxes[info.key] = s.boxes[info.key] || {}; s.boxes[info.key].hidden = true; }
}

function deleteSelected(){
  const s = cur();
  if (!s) return;
  if (state.selMulti.length >= 2){
    state.selMulti.forEach(sel => deleteOne(s, sel));
    state.selMulti = [];
  } else if (state.sel){
    deleteOne(s, state.sel);
  } else return;
  state.sel = null;
  refreshAll();
}

function reorderImage(dir){
  const s = cur();
  if (!s || !state.sel || !state.sel.startsWith('img:')) return;
  const i = s.images.findIndex(x => ('img:' + x.id) === state.sel);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= s.images.length) return;
  [s.images[i], s.images[j]] = [s.images[j], s.images[i]];
  refreshAll();
}

/* add a free-floating text box the user can place anywhere */
function addTextBox(){
  const s = cur();
  if (!s) return;
  checkpoint();
  s.texts = s.texts || [];
  const t = { id: uid(), text: 'Text', x: 480, y: 320, fs: 32 };   // w omitted → auto-fit to content
  s.texts.push(t);
  state.sel = 'text:' + t.id;
  refreshAll();
}

/* add a recurring deck-level overlay (shown on every slide, editable once) */
function addOverlay(){
  const d = state.deck;
  if (!d) return;
  checkpoint();
  d.overlays = d.overlays || [];
  const o = { id: uid(), type: 'text', text: 'Recurring text', x: 70, y: 110, fs: 20, italic: true, scope: 'all' };
  d.overlays.push(o);
  state.sel = 'overlay:' + o.id;
  refreshAll();
}

/* add a free arrow the user can aim between any two points */
function addArrow(){
  const s = cur();
  if (!s) return;
  checkpoint();
  s.arrows = s.arrows || [];
  const a = { id: uid(), from: { x: 520, y: 360 }, to: { x: 760, y: 360 } };
  s.arrows.push(a);
  state.sel = 'arrow:' + a.id;
  refreshAll();
}

/* Roadmap recaps: clone the deck's roadmap slide once before every section
   slide, highlighting the stop that matches that section's position. Re-runs
   are idempotent — existing recap slides are dropped and rebuilt in place,
   so this also re-syncs them after the roadmap or section order changes. */
function addRoadmapRecaps(){
  const d = state.deck;
  if (!d) return;
  const roadmap = d.slides.find(s => s.type === 'roadmap' && !s.recap);
  if (!roadmap || !roadmap.annotations.length){
    toast('Add a roadmap slide with points first');
    return;
  }
  const sections = d.slides.filter(s => s.type === 'section' && !s.recap);
  if (!sections.length){
    toast('No section slides to recap before');
    return;
  }
  checkpoint();
  const curId = (cur() || {}).id;
  d.slides = d.slides.filter(s => !s.recap);
  sections.forEach((sec, i) => {
    const recap = JSON.parse(JSON.stringify(roadmap));
    recap.id = uid();
    recap.recap = true;
    recap.recapFor = sec.id;
    recap.recapHighlight = Math.min(i, roadmap.annotations.length - 1);
    recap.annotations.forEach(a => a.id = uid());
    recap.images = [];
    recap.texts = [];
    recap.boxes = {};
    recap.layout = null;
    const idx = d.slides.findIndex(s => s.id === sec.id);
    d.slides.splice(idx, 0, recap);
  });
  if (curId){
    const newIdx = d.slides.findIndex(s => s.id === curId);
    if (newIdx >= 0) state.cur = newIdx;
  }
  state.cur = clamp(state.cur, 0, d.slides.length - 1);
  renderRail();
  selectSlide(state.cur);
  save();
  toast('Added a recap slide before each section');
}

/* ================= slide rail ================= */

function thumbNode(slide, i){
  const box = el('div', 'thumb-box');
  const scaleWrap = el('div', '', `transform:scale(${156 / SLIDE_W});transform-origin:top left;width:${SLIDE_W}px;height:${SLIDE_H}px;pointer-events:none;`);
  scaleWrap.appendChild(renderSlide(slide, state.deck, { index: i, total: state.deck.slides.length }));
  box.appendChild(scaleWrap);
  return box;
}

function renderRail(){
  const list = $('#rail-list');
  list.innerHTML = '';
  updateMissingBtn();
  if (!state.deck) return;
  state.deck.slides.forEach((s, i) => {
    const li = el('li', 'rail-item' + (i === state.cur ? ' current' : ''));
    li.draggable = true;
    li.dataset.index = i;
    li.appendChild(thumbNode(s, i));
    const meta = el('div', 'thumb-meta');
    meta.appendChild(el('span', '', '', String(i + 1)));
    meta.appendChild(el('span', 'type-tag', '', s.type));
    li.appendChild(meta);
    li.addEventListener('click', () => selectSlide(i));
    li.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/lf-slide', String(i));
      e.dataTransfer.effectAllowed = 'move';
    });
    li.addEventListener('dragover', e => {
      if (e.dataTransfer.types.includes('text/lf-slide')){ e.preventDefault(); li.classList.add('drag-over'); }
    });
    li.addEventListener('dragleave', () => li.classList.remove('drag-over'));
    li.addEventListener('drop', e => {
      e.preventDefault(); li.classList.remove('drag-over');
      const from = parseInt(e.dataTransfer.getData('text/lf-slide'), 10);
      const to = i;
      if (isNaN(from) || from === to) return;
      checkpoint();
      const [moved] = state.deck.slides.splice(from, 1);
      state.deck.slides.splice(to, 0, moved);
      state.cur = to;
      refreshAll();
    });
    list.appendChild(li);
  });
}

function refreshRailThumb(i){
  const li = $(`#rail-list .rail-item[data-index="${i}"]`);
  if (!li || !state.deck) return;
  const fresh = thumbNode(state.deck.slides[i], i);
  li.querySelector('.thumb-box').replaceWith(fresh);
}

/* ================= slide selection & toolbar ================= */

function selectSlide(i){
  if (!state.deck) return;
  state.cur = clamp(i, 0, state.deck.slides.length - 1);
  state.sel = null;
  state.selMulti = [];
  truncateMode = false;
  renderEditor();
  $$('#rail-list .rail-item').forEach((li, k) => li.classList.toggle('current', k === state.cur));
  updateToolbar();
  seedImagePanel();
  if (!$('#tab-layout').hidden) renderLayoutPanel();
  if (!$('#tab-background').hidden) showBgCurrent();
}

function updateToolbar(){
  updateFillUI();
  const s = cur();
  if (!s) return;
  $('#type-select').value = s.type;
  $('#theme-select').value = s.theme || '';
  $('#theme-select').disabled = !!state.deck.look;
  $('#btn-poster').classList.toggle('active', !!state.deck.look);
  $('#look-color').hidden = !state.deck.look;
  if (state.deck.look) $('#look-color').value = state.deck.lookColor || 'sun';
  $('#slide-pos').textContent = `${state.cur + 1} / ${state.deck.slides.length}`;
  $('#speaker-notes').value = s.notes || '';
}

function refreshAll(){
  renderEditor();
  renderRail();
  updateToolbar();
  save();
  measureSoon();
}
function measureSoon(){
  const d = state.deck;
  findBadCuts(d).then(ch => { if (ch && state.deck === d) updateMissingBtn(); });
  measureDeckPictures(d).then(ch => { if (ch && state.deck === d && !(document.activeElement && document.activeElement.isContentEditable)){ renderEditor(); renderRail(); syncPhotoText(); save(); } });
}

/* ================= undo / redo ================= */

const undoStack = [], redoStack = [];
const HISTORY_MAX = 60;

function snapshotDeck(){ return JSON.parse(JSON.stringify(state.deck)); }

/* Call BEFORE a mutation to record the state you can return to. */
let checkpointHold = false;   // set while Ask Claude applies a batch, so the whole batch is one undo step
function checkpoint(){
  if (!state.deck || checkpointHold) return;
  undoStack.push({ deck: snapshotDeck(), cur: state.cur });
  if (undoStack.length > HISTORY_MAX) undoStack.shift();
  redoStack.length = 0;
  updateUndoButtons();
  saveStatus = 'pending';
  updateSaveBtn();
}
function restore(snap){
  state.deck = snap.deck;
  state.cur = clamp(snap.cur, 0, state.deck.slides.length - 1);
  state.sel = null;
  $('#deck-title').value = state.deck.title || '';
  renderRail();
  selectSlide(state.cur);
  saveDeckNow();
  updateUndoButtons();
}
function undo(){
  if (!undoStack.length){ toast('Nothing to undo'); return; }
  redoStack.push({ deck: snapshotDeck(), cur: state.cur });
  restore(undoStack.pop());
}
function redo(){
  if (!redoStack.length){ toast('Nothing to redo'); return; }
  undoStack.push({ deck: snapshotDeck(), cur: state.cur });
  restore(redoStack.pop());
}
function updateUndoButtons(){
  const u = $('#btn-undo'), r = $('#btn-redo');
  if (u) u.disabled = !undoStack.length;
  if (r) r.disabled = !redoStack.length;
}

/* ================= layout panel ================= */

function showPanelTab(which){
  $$('.ip-tab').forEach(t => t.classList.toggle('current', t.dataset.tab === which));
  $('#tab-images').hidden = which !== 'images';
  $('#tab-layout').hidden = which !== 'layout';
  $('#tab-background').hidden = which !== 'background';
  $('#tab-pdf').hidden = which !== 'pdf';
  if (which === 'layout') renderLayoutPanel();
  if (which === 'background') showBgCurrent();
}

/* small schematic preview for each layout option */
function layoutIcon(key){
  const A = '#38bdf8', T = '#8090a2', P = '#33404f', IMG = '#22303e';
  const open = 'data:', svg = inner =>
    `<svg viewBox="0 0 120 68" preserveAspectRatio="none">${inner}</svg>`;
  const bar = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${c}"/>`;
  const head = (x = 8, y = 8, w = 60) => bar(x, y, w, 6, A);
  const tline = (x, y, w) => bar(x, y, w, 3, T);
  const img = (x, y, w, h) => bar(x, y, w, h, IMG);
  const panel = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${P}"/>`;
  const dot = (cx, cy) => `<circle cx="${cx}" cy="${cy}" r="4" fill="none" stroke="${A}" stroke-width="1.5"/>`;
  switch (key){
    case 'cinematic': return svg(img(0, 0, 120, 68)
      + `<rect x="0" y="40" width="120" height="28" fill="rgba(6,12,20,.55)"/>`
      + bar(8, 48, 64, 8, A) + tline(8, 60, 40));
    case 'annotated': return svg(img(44, 18, 32, 36) + tline(10, 22, 26) + tline(10, 30, 22) + tline(84, 22, 26) + tline(84, 30, 20)
      + `<line x1="38" y1="28" x2="44" y2="30" stroke="${A}" stroke-width="1"/><line x1="76" y1="30" x2="82" y2="28" stroke="${A}" stroke-width="1"/>`);
    case 'cards': return svg(img(44, 18, 32, 36)
      + `<rect x="6" y="8" width="32" height="18" rx="3" fill="none" stroke="${A}" stroke-width="1.5"/>` + tline(11, 20, 20)
      + `<rect x="82" y="12" width="32" height="18" rx="3" fill="none" stroke="${A}" stroke-width="1.5"/>` + tline(87, 24, 20)
      + `<rect x="6" y="42" width="32" height="18" rx="3" fill="none" stroke="${A}" stroke-width="1.5"/>` + tline(11, 54, 20)
      + `<line x1="38" y1="20" x2="44" y2="28" stroke="${A}" stroke-width="1"/><line x1="82" y1="24" x2="76" y2="30" stroke="${A}" stroke-width="1"/><line x1="38" y1="50" x2="44" y2="44" stroke="${A}" stroke-width="1"/>`);
    case 'figureRight': return svg(head(8, 10, 44) + tline(8, 26, 40) + tline(8, 34, 36) + tline(8, 42, 38) + img(66, 14, 46, 44));
    case 'figureLeft': return svg(img(8, 14, 46, 44) + head(64, 10, 44) + tline(64, 26, 40) + tline(64, 34, 36) + tline(64, 42, 38));
    case 'spotlight': return svg(img(8, 12, 56, 46) + head(72, 16, 40) + tline(72, 32, 36) + tline(72, 40, 30));
    case 'bandTop': return svg(head(8, 8, 50) + img(8, 18, 104, 22) + panel(8, 46, 30, 16) + panel(45, 46, 30, 16) + panel(82, 46, 30, 16));
    case 'panels': return svg(head(8, 8, 50) + panel(8, 20, 50, 18) + panel(62, 20, 50, 18) + panel(8, 42, 50, 18) + panel(62, 42, 50, 18));
    case 'comparison': return svg(head(8, 8, 50) + panel(8, 20, 50, 40) + panel(62, 20, 50, 40) + tline(14, 28, 38) + tline(68, 28, 38));
    case 'table': return svg(head(8, 8, 50)
      + panel(8, 20, 104, 40)
      + bar(30, 20, 1, 40, IMG)
      + `<line x1="8" y1="33" x2="112" y2="33" stroke="${T}" stroke-width="0.7"/><line x1="8" y1="46" x2="112" y2="46" stroke="${T}" stroke-width="0.7"/>`
      + bar(12, 24, 14, 4, A) + tline(34, 24, 72)
      + bar(12, 37, 14, 4, A) + tline(34, 37, 66)
      + bar(12, 50, 14, 4, A) + tline(34, 50, 74));
    case 'timeline': return svg(head(8, 8, 50) + dot(20, 38) + dot(50, 38) + dot(80, 38) + dot(110, 38)
      + `<line x1="24" y1="38" x2="46" y2="38" stroke="${A}" stroke-width="1.2"/><line x1="54" y1="38" x2="76" y2="38" stroke="${A}" stroke-width="1.2"/><line x1="84" y1="38" x2="106" y2="38" stroke="${A}" stroke-width="1.2"/>`);
    case 'statement': return svg(bar(10, 18, 70, 9, A) + bar(10, 30, 50, 9, A) + tline(10, 48, 40) + tline(10, 55, 34));
    case 'quote': return svg(`<text x="16" y="30" font-size="22" fill="${A}">“</text>` + bar(24, 24, 72, 6, T) + bar(30, 36, 60, 6, T) + tline(40, 50, 40));
    case 'gallery': return svg(head(8, 8, 50) + img(8, 20, 50, 18) + img(62, 20, 50, 18) + img(8, 42, 50, 18) + img(62, 42, 50, 18));
    case 'scene': return svg(head(6, 6, 46)
      + `<path d="M22 30 l4 -9 4 9 9 1 -7 6 2 9 -8 -5 -8 5 2 -9 -7 -6z" fill="#e0894a"/>`
      + `<circle cx="62" cy="36" r="9" fill="#7c5ca8"/><ellipse cx="96" cy="30" rx="12" ry="7" fill="#b7793f"/>`
      + tline(16, 50, 20) + tline(52, 50, 20) + tline(86, 44, 20) + bar(50, 59, 62, 5, T));
    case 'profile': return svg(head(6, 6, 50) + `<rect x="6" y="16" width="66" height="40" rx="2" fill="#fff"/>` + img(9, 19, 60, 34)
      + `<ellipse cx="94" cy="24" rx="17" ry="9" fill="${IMG}" stroke="#fff" stroke-width="1.5"/>`
      + `<ellipse cx="94" cy="46" rx="17" ry="9" fill="${IMG}" stroke="#fff" stroke-width="1.5"/>` + bar(40, 60, 72, 5, T));
    case 'figureGrid': return svg(head(8, 8, 50)
      + img(8, 20, 50, 40) + bar(8, 50, 50, 7, P)
      + img(62, 20, 50, 40) + bar(62, 50, 50, 7, P));
    case 'titleCenter': return svg(bar(30, 26, 60, 8, A) + bar(40, 40, 40, 4, T));
    case 'titleLeft': return svg(bar(10, 24, 70, 8, A) + bar(10, 38, 40, 4, T));
    case 'sectionCenter': return svg(`<text x="46" y="44" font-size="22" fill="${P}">01</text>` + bar(34, 30, 52, 7, A));
    case 'sectionLeft': return svg(`<text x="86" y="46" font-size="22" fill="${P}">01</text>` + bar(10, 30, 52, 7, A));
    case 'arrChart': return svg(head(8, 6, 50) + `<rect x="8" y="18" width="58" height="42" fill="${IMG}"/>` + bar(14, 24, 44, 6, A) + bar(14, 35, 32, 6, A) + bar(14, 46, 18, 6, A) + tline(74, 24, 17) + tline(96, 24, 17) + tline(74, 42, 17) + tline(96, 42, 17));
    case 'arrCircle': return svg(`<circle cx="114" cy="34" r="38" fill="${IMG}" stroke="${A}" stroke-width="2"/>` + head(8, 8, 52) + tline(8, 24, 48) + tline(8, 34, 44) + tline(8, 44, 48));
    case 'arrIdea': return svg(img(0, 0, 42, 32) + `<rect x="0" y="32" width="42" height="36" fill="#2b3170"/>` + bar(6, 42, 28, 4, '#fff') + bar(6, 50, 22, 4, '#fff') + head(50, 8, 44) + tline(50, 24, 60) + tline(50, 34, 54) + tline(50, 44, 58));
    case 'arrCenter': return svg(head(34, 6, 52) + `<rect x="44" y="18" width="32" height="40" rx="16" fill="${IMG}"/>` + tline(12, 26, 26) + tline(16, 46, 22) + tline(82, 26, 26) + tline(82, 46, 22));
    case 'arrSlant': return svg(`<path d="M0 0H54L38 68H0Z" fill="${IMG}"/><path d="M54 0L38 68" stroke="${A}" stroke-width="2"/>` + head(62, 8, 44) + tline(60, 24, 50) + tline(57, 34, 50) + tline(54, 44, 50));
    case 'arrPath': return svg(img(0, 0, 120, 22) + head(8, 27, 44) + `<line x1="12" y1="44" x2="112" y2="44" stroke="${A}" stroke-width="1.2"/>` + dot(12, 44) + dot(40, 44) + dot(68, 44) + dot(96, 44) + tline(9, 54, 20) + tline(37, 54, 20) + tline(65, 54, 20) + tline(93, 54, 20));
    case 'takeawayCenter': return svg(bar(20, 28, 80, 7, A) + bar(34, 40, 52, 4, T));
    case 'takeawayQuote': return svg(`<text x="14" y="32" font-size="22" fill="${A}">“</text>` + bar(24, 26, 74, 7, T) + bar(32, 38, 58, 5, T));
    case 'roadmapAuto': return svg(dot(24, 34) + dot(60, 34) + dot(96, 34) + `<line x1="28" y1="34" x2="56" y2="34" stroke="${A}" stroke-width="1.2"/><line x1="64" y1="34" x2="92" y2="34" stroke="${A}" stroke-width="1.2"/>`);
    default: return svg(head() + tline(8, 24, 80));
  }
}

function renderLayoutPanel(){
  const list = $('#layout-list');
  if (!list) return;
  list.innerHTML = '';
  const s = cur();
  if (!s) return;
  const opts = LAYOUTS[s.type] || [];
  arrangementCards(list, s);
  const curLay = s.type === 'content' ? effContentLayout(s) : (s.layout || (opts[0] && opts[0].key));
  for (const o of opts){
    if (o.retired && o.key !== curLay) continue;   // layouts we no longer use (kept for old slides)
    const card = el('div', 'layout-card' + (o.key === curLay ? ' current' : ''));
    card.title = o.label + (o.needs === 'image' ? ' — works best with an image' : '');
    card.innerHTML = layoutIcon(o.key);
    card.appendChild(el('div', 'lc-name', '', o.label));
    card.addEventListener('click', () => applyLayout(o.key));
    list.appendChild(card);
  }
  if (s.type !== 'content')
    list.appendChild(el('div', 'layout-note', '',
      'Switch the slide Type to “Content” for the content layouts.'));
}

function applyLayout(key){
  const s = cur();
  if (!s) return;
  checkpoint();
  posterOff(s);
  restoreArrangement(s);
  s.layout = key;
  // clear manual geometry so the new layout's defaults apply cleanly
  s.boxes = {};
  s.annotations.forEach(a => { delete a.x; delete a.y; delete a.w; delete a.fs; });
  // reflow images into the layout's zones
  if (s.type === 'content'){
    const L = contentLayout(s);
    const zones = L.galleryZones || L.figZones || [];
    s.images.forEach((im, i) => {
      if (L.fullBleed && i === 0){ Object.assign(im, { x: 0, y: 0, w: 1280, h: 720 }); return; }
      const z = zones[i] || zones[0];
      if (z) Object.assign(im, fitRect(im.w, im.h, z));
    });
  }
  if (state.deck.look) posterOn(s, [], state.deck, () => null);     // the poster look keeps this layout, in its colors
  state.sel = null;
  refreshAll();
  renderLayoutPanel();
}

/* ================= image panel ================= */

const LIC_FMT = l => (l === 'cc0' ? 'CC0' : 'CC ' + l.toUpperCase());

/* PhyloPic is a hypermedia API keyed on a daily "build" number; cache it for
   the session and refetch if a request later reveals it's stale. */
let _phylopicBuild = 0;
async function phylopicBuild(force){
  if (_phylopicBuild && !force) return _phylopicBuild;
  const j = await getJSON('https://api.phylopic.org/', { headers: { Accept: 'application/vnd.phylopic.v2+json' } });
  _phylopicBuild = j.build;
  return _phylopicBuild;
}
function phylopicLicName(href){
  href = href || '';
  if (/publicdomain\/(mark|zero)|\/cc0\//i.test(href)) return 'Public Domain';
  const m = href.match(/licenses\/(by(?:-[a-z]+)*)/i);
  return m ? 'CC ' + m[1].toUpperCase() : 'Open license';
}

const PROVIDERS = {
  openverse: {
    label: 'Openverse',
    ready: () => true,
    async search(q, opts = {}){
      let url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=20`;
      // bias toward PNGs/SVGs, which are the formats that can carry transparency
      if (opts.transparent) url += '&extension=png,svg';
      const j = await getJSON(url);
      return (j.results || []).map(r => ({
        provider:'openverse', id:'ov-' + r.id,
        thumb: r.thumbnail, full: r.url || r.thumbnail,
        title: r.title || '', author: r.creator || 'Unknown',
        authorUrl: r.creator_url || '', pageUrl: r.foreign_landing_url || '',
        license: r.license ? LIC_FMT(r.license) + (r.license_version ? ' ' + r.license_version : '') : 'Open license',
        licenseUrl: r.license_url || '', sourceName:'Openverse',
      }));
    },
  },
  wikimedia: {
    label: 'Wikimedia Commons',
    ready: () => true,
    async search(q, opts = {}){
      // PNG/SVG/GIF can carry an alpha channel; plain "bitmap" pulls in JPEGs too
      const filetype = opts.transparent ? 'filetype:png OR filetype:svg OR filetype:gif' : 'filetype:bitmap';
      const u = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*'
        + '&generator=search&gsrsearch=' + encodeURIComponent(filetype + ' ' + q)
        + '&gsrlimit=20&gsrnamespace=6&prop=imageinfo&iiprop=url%7Cextmetadata%7Csize&iiurlwidth=480';
      const j = await getJSON(u);
      const pages = Object.values((j.query && j.query.pages) || {});
      return pages.map(p => {
        const ii = p.imageinfo && p.imageinfo[0];
        if (!ii) return null;
        const md = ii.extmetadata || {};
        let full = ii.url;
        if (ii.width > 1600 && ii.thumburl) full = ii.thumburl.replace(/\/(\d+)px-/, '/1280px-');
        return {
          provider:'wikimedia', id:'wm-' + p.pageid,
          thumb: ii.thumburl || ii.url, full,
          title: (p.title || '').replace(/^File:/, ''),
          author: stripHTML(md.Artist && md.Artist.value) || 'Unknown',
          authorUrl: '', pageUrl: ii.descriptionurl || '',
          license: (md.LicenseShortName && md.LicenseShortName.value) || 'See file page',
          licenseUrl: (md.LicenseUrl && md.LicenseUrl.value) || '', sourceName:'Wikimedia',
        };
      }).filter(Boolean);
    },
  },
  phylopic: {
    label: 'PhyloPic (silhouettes)',
    ready: () => true,
    async search(q){
      // PhyloPic is taxonomic & prefix-matched, so resolve the free-text query
      // into real organism names via autocomplete first. Fetch the top few
      // matches (not just the first — "hummingbird" autocompletes to a moth
      // before the bird) so the right silhouette shows up in the gallery.
      const H = { headers: { Accept: 'application/vnd.phylopic.v2+json' } };
      let build;
      try { build = await phylopicBuild(); } catch (e){ return []; }
      const ac = async term => {
        try {
          const j = await getJSON(`https://api.phylopic.org/autocomplete?build=${build}&query=${encodeURIComponent(term.toLowerCase())}`, H);
          return j.matches || [];
        } catch (e){ return []; }
      };
      let names = await ac(q);
      if (!names.length){
        const words = q.trim().split(/\s+/);
        if (words.length > 1) names = await ac(words[words.length - 1]);  // "arctic tern" → "tern" → "terns"
      }
      names = [...new Set(names)].slice(0, 4);
      if (!names.length) return [];
      const lists = await Promise.all(names.map(async name => {
        try {
          const j = await getJSON(`https://api.phylopic.org/nodes?build=${build}&filter_name=${encodeURIComponent(name)}&page=0&embed_primaryImage=true&embed_items=true`, H);
          const items = (j._embedded && j._embedded.items) || [];
          return items.map(it => {
            const pi = it._embedded && it._embedded.primaryImage;
            const L = pi && pi._links;
            if (!L || !L.rasterFiles || !L.rasterFiles.length) return null;
            const full = L.rasterFiles[0].href;            // largest raster first
            const thumb = (L.thumbnailFiles && L.thumbnailFiles[0] && L.thumbnailFiles[0].href) || full;
            const uuid = (full.match(/\/images\/([0-9a-f-]+)\//) || [])[1] || '';
            const node = (L.nodes && L.nodes[0]) || {};
            const licHref = (L.license && L.license.href) || '';
            return {
              provider: 'phylopic', id: 'pp-' + (uuid || full.slice(-40)),
              thumb, full,
              title: node.title || name,
              author: (L.contributor && L.contributor.title) || 'PhyloPic contributor',
              authorUrl: '',
              pageUrl: uuid ? 'https://www.phylopic.org/images/' + uuid : 'https://www.phylopic.org',
              license: phylopicLicName(licHref), licenseUrl: licHref,
              sourceName: 'PhyloPic',
            };
          }).filter(Boolean);
        } catch (e){ return []; }
      }));
      return interleave(lists);
    },
  },
  unsplash: {
    label: 'Unsplash',
    ready: () => !!settings.unsplashKey,
    async search(q, opts = {}){
      // Unsplash serves photos only (no transparency), so steer the query
      // toward illustration-style results that are more likely to be cut out
      const term = opts.transparent ? `${q} transparent png` : q;
      const j = await getJSON(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(term)}&per_page=20&client_id=${settings.unsplashKey}`);
      return (j.results || []).map(r => ({
        provider:'unsplash', id:'us-' + r.id,
        thumb: r.urls.small, full: r.urls.regular,
        title: r.alt_description || '', author: r.user.name,
        authorUrl: r.user.links.html + '?utm_source=lectureflow&utm_medium=referral',
        pageUrl: r.links.html, license:'Unsplash License',
        licenseUrl:'https://unsplash.com/license',
        downloadLocation: r.links.download_location, sourceName:'Unsplash',
      }));
    },
  },
  pexels: {
    label: 'Pexels',
    ready: () => !!settings.pexelsKey,
    async search(q, opts = {}){
      // Pexels has no transparency filter either; nudge the query the same way
      const term = opts.transparent ? `${q} transparent png` : q;
      const j = await getJSON(`https://api.pexels.com/v1/search?query=${encodeURIComponent(term)}&per_page=20`,
        { headers: { Authorization: settings.pexelsKey } });
      return (j.photos || []).map(r => ({
        provider:'pexels', id:'px-' + r.id,
        thumb: r.src.medium, full: r.src.large2x || r.src.large,
        title: r.alt || '', author: r.photographer,
        authorUrl: r.photographer_url, pageUrl: r.url,
        license:'Pexels License', licenseUrl:'https://www.pexels.com/license/',
        sourceName:'Pexels',
      }));
    },
  },
  google: {
    label: 'Google Images',
    ready: () => !!settings.googleKey && !!settings.googleCx,
    async search(q, opts = {}){
      // Custom Search API caps results at 10 per request (vs. 20 for the
      // other providers above)
      let url = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(settings.googleKey)}`
        + `&cx=${encodeURIComponent(settings.googleCx)}&searchType=image&num=10&q=${encodeURIComponent(q)}`;
      if (opts.transparent) url += '&fileType=png';
      const j = await getJSON(url);
      return (j.items || []).map(r => ({
        provider:'google', id:'gg-' + r.link,
        thumb: (r.image && r.image.thumbnailLink) || r.link, full: r.link,
        title: r.title || '', author: r.displayLink || 'Unknown site',
        authorUrl: '', pageUrl: (r.image && r.image.contextLink) || '',
        // general web results — unlike the other providers, these aren't
        // pre-cleared for reuse, so flag that plainly in the attribution
        license: 'Unknown — verify rights before reuse', licenseUrl: '',
        sourceName: 'Google Images',
      }));
    },
  },
  serper: {
    label: 'Google Images (Serper)',
    ready: () => !!settings.serperKey,
    async search(q, opts = {}){
      const term = opts.transparent ? `${q} transparent png` : q;
      const j = await getJSON('https://google.serper.dev/images', {
        method: 'POST',
        headers: { 'X-API-KEY': settings.serperKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: term, num: opts.limit || 30 }),
      });
      return (j.images || []).map((r, i) => ({
        provider: 'serper', id: 'sp-' + i + '-' + (r.imageUrl || '').slice(-24),
        thumb: r.thumbnailUrl || r.imageUrl, full: r.imageUrl,
        title: r.title || '', author: r.source || r.domain || 'Unknown site',
        authorUrl: r.link || '', pageUrl: r.link || '',
        // raw web results — not pre-cleared for reuse like the open-license providers
        license: 'Unknown — verify rights before reuse', licenseUrl: '',
        sourceName: 'Google Images',
      }));
    },
  },
  bing: {
    label: 'Bing Images',
    ready: () => !!settings.bingKey,
    async search(q, opts = {}){
      const params = new URLSearchParams({
        q, count: opts.limit || 20,
        safeSearch: 'Moderate',
      });
      if (opts.transparent) params.set('imageType', 'Transparent');
      const j = await getJSON(
        `https://api.bing.microsoft.com/v7.0/images/search?${params}`,
        { headers: { 'Ocp-Apim-Subscription-Key': settings.bingKey } }
      );
      return (j.value || []).map(r => ({
        provider: 'bing', id: 'bing-' + encodeURIComponent(r.contentUrl).slice(0, 40),
        thumb: r.thumbnailUrl, full: r.contentUrl,
        title: r.name || '', author: r.hostPageDisplayUrl || '',
        authorUrl: r.hostPageUrl || '', pageUrl: r.hostPageUrl || '',
        license: (r.license && r.license.name) || 'Verify before reuse',
        licenseUrl: (r.license && r.license.url) || '',
        sourceName: 'Bing Images',
      }));
    },
  },
  pixabay: {
    label: 'Pixabay',
    ready: () => !!settings.pixabayKey,
    async search(q, opts = {}){
      let url = `https://pixabay.com/api/?key=${settings.pixabayKey}&q=${encodeURIComponent(q)}&per_page=20&safesearch=true&image_type=all`;
      if (opts.transparent) url += '&colors=transparent';
      const j = await getJSON(url);
      return (j.hits || []).map(r => ({
        provider: 'pixabay', id: 'pbx-' + r.id,
        thumb: r.webformatURL, full: r.largeImageURL || r.webformatURL,
        title: r.tags || '', author: r.user,
        authorUrl: `https://pixabay.com/users/${r.user}-${r.user_id}/`,
        pageUrl: r.pageURL, license: 'Pixabay License',
        licenseUrl: 'https://pixabay.com/service/license-summary/', sourceName: 'Pixabay',
      }));
    },
  },
  brave: {
    label: 'Brave Images',
    ready: () => !!settings.braveKey,
    async search(q, opts = {}){
      const params = new URLSearchParams({ q, count: opts.limit || 20, safesearch: 'moderate' });
      if (opts.transparent) params.set('image_type', 'transparent');
      const j = await getJSON(
        `https://api.search.brave.com/res/v1/images/search?${params}`,
        { headers: { 'Accept': 'application/json', 'Accept-Encoding': 'gzip', 'X-Subscription-Token': settings.braveKey } }
      );
      return (j.results || []).map(r => ({
        provider: 'brave', id: 'brave-' + encodeURIComponent(r.properties?.url || r.url || '').slice(0, 40),
        thumb: r.thumbnail?.src || '', full: r.properties?.url || r.thumbnail?.original || '',
        title: r.title || '', author: r.source || '',
        authorUrl: r.url || '', pageUrl: r.url || '',
        license: 'Unknown — verify rights before reuse', licenseUrl: '',
        sourceName: 'Brave Images',
      }));
    },
  },
};

function ipStatus(msg, isErr){
  const st = $('#ip-status');
  if (!msg){ st.hidden = true; return; }
  st.hidden = false;
  st.textContent = msg;
  st.classList.toggle('err', !!isErr);
}

let autoImages = settings.autoImages !== false;
const autoSearchSoon = debounce(() => {
  if (!autoImages || !state.deck || $('#screen-editor').hidden) return;
  const q = $('#ip-query').value.trim();
  if (!q || q === lastAutoQuery) return;
  // don't clobber results the user is actively browsing for the same query
  runImageSearch({ auto: true });
}, 500);

/* fill the search box with a simplified primary term and show any
   alternate subjects (from "alternatively"/"or") as optional chips */
function seedQueryFromText(text){
  const { primary, alternates } = splitFigureTerms(text);
  $('#ip-query').value = primary;
  renderAltChips(alternates);
  return primary;
}

function renderAltChips(alternates){
  const box = $('#ip-alts');
  if (!box) return;
  box.innerHTML = '';
  box.hidden = !alternates.length;
  alternates.forEach(term => {
    const label = el('label', 'ip-alt-chip', '', null);
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.dataset.term = term;
    label.appendChild(cb);
    label.appendChild(document.createTextNode(term));
    cb.addEventListener('change', () => {
      label.classList.toggle('active', cb.checked);
      runImageSearch();
    });
    box.appendChild(label);
  });
}

/* suggestion chips: each is a concrete query; clicking one searches it */
function renderTermChips(terms, active){
  const box = $('#ip-alts');
  if (!box) return;
  box.innerHTML = '';
  box.hidden = !terms.length;
  if (!terms.length) return;
  box.appendChild(el('span', 'ip-try', '', 'Try:'));
  terms.forEach(term => {
    const b = el('button', 'ip-alt-chip' + (term === active ? ' active' : ''), '', term);
    b.type = 'button';
    b.dataset.term = term;
    b.addEventListener('click', () => {
      $('#ip-query').value = term;
      $$('#ip-alts .ip-alt-chip').forEach(c => c.classList.toggle('active', c === b));
      runImageSearch();
    });
    box.appendChild(b);
  });
}
function chipTerms(){ return $$('#ip-alts .ip-alt-chip').map(c => c.dataset.term); }

function seedImagePanel(){
  const s = cur();
  if (!s) return;
  // scene: search for the next subject that still needs its image
  if (isFillLayout(s) && nextTarget(s)){
    const open = fillTargets(s).filter(t => !t.filled && t.subject);
    const key = s.id + ':' + open.length;
    if (panelSeedFor !== key){
      panelSeedFor = key;
      const subjects = open.map(t => t.subject.toLowerCase());
      $('#ip-query').value = subjects[0] || '';
      renderTermChips(subjects, subjects[0]);
    }
    autoSearchSoon();
    return;
  }
  if (panelSeedFor !== s.id){
    panelSeedFor = s.id;
    const sid = s.id;
    const cached = cachedSearchTerms(s);
    let first = cached || localSearchTerms(s);
    if (!first.length && state.deck.title) first = [keywordize(state.deck.title, 3)];
    $('#ip-query').value = first[0] || '';
    renderTermChips(first, first[0]);
    if (!cached && settings.anthropicKey){
      // wait (briefly) for the smarter suggestions before the automatic search
      const timeout = new Promise(r => setTimeout(() => r(null), 3000));
      Promise.race([slideSearchTerms(s), timeout]).then(terms => {
        if (panelSeedFor !== sid) return;
        const typed = $('#ip-query').value.trim();
        if (terms && terms.length && typed === (first[0] || '')){
          $('#ip-query').value = terms[0];
          renderTermChips(terms, terms[0]);
        }
        autoSearchSoon();
      });
      return;
    }
  }
  autoSearchSoon();
}

function interleave(lists){
  const out = [];
  const max = Math.max(0, ...lists.map(l => l.length));
  for (let i = 0; i < max; i++)
    for (const l of lists)
      if (i < l.length) out.push(l[i]);
  return out;
}

/* fan out to the given (or every ready) provider for a query plus optional
   alternate terms, interleave + de-dupe the results. Shared by the side panel
   search and the batch "Fill figures" pass. */
async function fetchImages(query, { limit = 24, alts = [], provs, transparent = false } = {}){
  provs = provs || Object.keys(PROVIDERS).filter(k => PROVIDERS[k].ready());
  const queries = [query, ...alts].filter(Boolean).map(stripFill);
  const perTerm = await Promise.all(queries.map(async term => {
    const settled = await Promise.allSettled(provs.map(p => PROVIDERS[p].search(term, { transparent })));
    return {
      lists: settled.map(s => s.status === 'fulfilled' ? s.value : []),
      failed: settled.map((s, i) => s.status === 'rejected' ? PROVIDERS[provs[i]].label : null).filter(Boolean),
    };
  }));
  const seen = new Set();
  const results = interleave(perTerm.map(t => interleave(t.lists)))
    .filter(r => { const k = r.provider + ':' + r.id; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, limit);
  return { results, failed: [...new Set(perTerm.flatMap(t => t.failed))] };
}

let searchToken = 0;
let lastAutoQuery = null;
async function runImageSearch(opts = {}){
  const auto = !!opts.auto;
  const q = $('#ip-query').value.trim();
  if (!q){ if (!auto) ipStatus('Type a search query first.'); return; }
  const sel = $('#ip-provider').value;
  let provs;
  if (sel === 'all' || auto){
    provs = Object.keys(PROVIDERS).filter(k => PROVIDERS[k].ready());
  } else {
    if (!PROVIDERS[sel].ready()){
      ipStatus(`${PROVIDERS[sel].label} needs an API key — add it in Settings (⚙).`, true);
      return;
    }
    provs = [sel];
  }
  if (auto) lastAutoQuery = q;
  const token = ++searchToken;
  $('#ip-results').innerHTML = '';
  ipStatus((auto ? 'Suggestions for this slide — searching ' : 'Searching ')
    + provs.map(p => PROVIDERS[p].label).join(', ') + '…');

  const transparent = $('#ip-transparent').checked;
  // textbook figures matching this slide come first (skipped for cut-out searches)
  let lib = [];
  if (!transparent){
    const s = cur();
    try {
      lib = (await Promise.all((await figLibMatchText(q + ' ' + ((s && (s.figure || s.headline)) || ''), 4))
        .map(figLibResult))).filter(Boolean);
    } catch (e){}
  }
  const web = await fetchImages(q, { limit: auto ? 15 : 48, provs, transparent });
  const merged = [...lib, ...web.results], failedProvs = web.failed;
  if (token !== searchToken) return;

  if (!merged.length){
    // nothing for this query: move on to the next suggestion automatically
    const terms = chipTerms();
    const next = terms[terms.indexOf(q) + 1];
    const tries = opts.tries || 0;
    if (next && tries < 4){
      $('#ip-query').value = next;
      $$('#ip-alts .ip-alt-chip').forEach(c => c.classList.toggle('active', c.dataset.term === next));
      ipStatus(`Nothing for “${q}”, trying “${next}”…`);
      if (auto) lastAutoQuery = next;
      return runImageSearch({ ...opts, tries: tries + 1 });
    }
    ipStatus('No results.' + (failedProvs.length ? ` (${failedProvs.join(', ')} failed)` : '')
      + (terms.length ? ' Try another suggestion above, or type your own.' : ''), !!failedProvs.length);
    return;
  }

  // load thumbnails; silently skip any that fail so only working images appear
  const grid = $('#ip-results');
  const { shown, skipped } = await loadResultCells(grid, merged, resultCell,
    n => ipStatus(`${n} image${n === 1 ? '' : 's'}…`), () => token !== searchToken);
  if (token !== searchToken) return;
  ipStatus(`${shown} image${shown === 1 ? '' : 's'}`
    + (skipped ? ` · ${skipped} broken skipped` : '')
    + (failedProvs.length ? ` · ${failedProvs.join(', ')} failed` : ''));
}

/* load thumbnails for search results, appending a cell for each that loads OK;
   silently skip any that fail so only working images appear */
async function loadResultCells(grid, results, cellFn, onProgress, isStale){
  let shown = 0, skipped = 0;
  await Promise.allSettled(results.map(r => new Promise(resolve => {
    const im = new Image();
    const t = setTimeout(() => { im.src = ''; skipped++; resolve(); }, 14000);
    im.onload = () => {
      clearTimeout(t);
      if (isStale()) return resolve();
      grid.appendChild(cellFn(r, im));
      shown++;
      onProgress(shown);
      resolve();
    };
    im.onerror = () => { clearTimeout(t); skipped++; resolve(); };
    im.src = r.thumb;
  })));
  return { shown, skipped };
}

function resultCell(r, imEl, onInsert){
  const cell = el('div', 'ip-cell');
  cell.title = `${r.title || 'Untitled'}\n${r.author} — ${r.sourceName}\n${r.license}\nClick to insert · drag onto the slide`;
  imEl.alt = r.title || '';
  const wrap = el('div', 'ip-imgwrap');
  wrap.appendChild(imEl);
  cell.appendChild(wrap);
  cell.appendChild(el('span', 'ip-src', '', r.sourceName));
  cell.appendChild(el('span', 'ip-add', '', '＋ Insert'));
  const meta = el('div', 'ip-meta');
  meta.innerHTML = `${escHTML(r.author)} · <span class="lic">${escHTML(r.license)}</span>`;
  cell.appendChild(meta);
  cell.addEventListener('click', () => (onInsert || insertImageFromResult)(r));
  cell.draggable = true;
  cell.addEventListener('dragstart', e => {
    e.dataTransfer.setData('text/lf-image', JSON.stringify(r));
    e.dataTransfer.effectAllowed = 'copy';
  });
  return cell;
}

/* ---------- "your images" (drag-and-drop / browse from computer) ----------
   session-only — never written to localStorage; once an image is inserted
   onto a slide it's embedded as a data-URL on that slide like any other. */
let localImages = [];

async function addLocalFiles(files){
  const imgFiles = [...files].filter(f => f.type.startsWith('image/'));
  if (!imgFiles.length) return;
  for (const f of imgFiles){
    try {
      const src = await blobToDataURL(f);
      localImages.unshift({
        provider: 'local', id: 'local-' + uid(),
        thumb: src, full: src,
        title: f.name, author: '', authorUrl: '', license: '', licenseUrl: '', pageUrl: '',
        sourceName: 'Your device',
      });
    } catch (e) { /* unreadable file — skip */ }
  }
  renderLocalImages();
  toast(`${imgFiles.length} image${imgFiles.length === 1 ? '' : 's'} added — click or drag onto the slide`);
}

function removeLocalImage(id){
  localImages = localImages.filter(r => r.id !== id);
  renderLocalImages();
}

function clearLocalImages(){
  localImages = [];
  renderLocalImages();
}

function renderLocalImages(){
  const grid = $('#ip-local-results');
  if (!grid) return;
  const wrap = $('#ip-local');
  if (wrap) wrap.hidden = !localImages.length;
  const count = $('#ip-local-count');
  if (count) count.textContent = `Your uploads (${localImages.length})`;
  grid.innerHTML = '';
  localImages.forEach(r => grid.appendChild(localResultCell(r)));
}

function localResultCell(r){
  const cell = el('div', 'ip-cell');
  cell.title = `${r.title}\nClick to insert · drag onto the slide`;
  const imEl = new Image();
  imEl.src = r.thumb;
  imEl.alt = r.title || '';
  const wrap = el('div', 'ip-imgwrap');
  wrap.appendChild(imEl);
  cell.appendChild(wrap);
  const x = el('button', 'ip-cell-x', '', '✕');
  x.type = 'button';
  x.title = 'Remove this upload from the panel';
  x.addEventListener('click', e => { e.stopPropagation(); removeLocalImage(r.id); });
  cell.appendChild(x);
  cell.appendChild(el('span', 'ip-src', '', 'Your image'));
  cell.appendChild(el('span', 'ip-add', '', '＋ Insert'));
  const meta = el('div', 'ip-meta');
  meta.appendChild(document.createTextNode(r.title || 'Untitled'));
  const rm = el('span', 'ip-local-rm', '', '✕ remove');
  rm.addEventListener('click', e => { e.stopPropagation(); removeLocalImage(r.id); });
  meta.appendChild(rm);
  cell.appendChild(meta);
  cell.addEventListener('click', () => insertImageFromResult(r));
  cell.draggable = true;
  cell.addEventListener('dragstart', e => {
    e.dataTransfer.setData('text/lf-image', JSON.stringify(r));
    e.dataTransfer.effectAllowed = 'copy';
  });
  return cell;
}

/* ---------- PDF readings: upload a PDF, extract figures (auto or manual crop) ----------
   session-only — the PDF itself is never written to localStorage; once a figure is
   inserted onto a slide it's embedded as a data-URL like any other image. */
let pdfState = null; // { doc, file, numPages, pageNum, page, viewport, figures, cropMode }

let pdfjsReady = false, pdfjsLoading = null;
function ensurePdfJs(){
  if (pdfjsReady) return Promise.resolve();
  if (!pdfjsLoading){
    pdfjsLoading = loadScript('https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js')
      .then(() => {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
        pdfjsReady = true;
      });
  }
  return pdfjsLoading;
}

function pdfStatus(msg, isErr){
  const st = $('#pdf-status');
  if (!msg){ st.hidden = true; return; }
  st.hidden = false;
  st.textContent = msg;
  st.classList.toggle('err', !!isErr);
}

async function loadPdfFile(file){
  if (!file || file.type !== 'application/pdf'){ pdfStatus('That file is not a PDF', true); return; }
  pdfStatus('Loading PDF…');
  try {
    await ensurePdfJs();
    const buf = await file.arrayBuffer();
    const doc = await window.pdfjsLib.getDocument({ data: buf }).promise;
    pdfState = { doc, file, numPages: doc.numPages, pageNum: 1, page: null, viewport: null, figures: [], cropMode: false, highResCanvas: null };
    $('#pdf-doc-name').textContent = `${file.name} · ${doc.numPages} page${doc.numPages === 1 ? '' : 's'}`;
    $('#pdf-doc').hidden = false;
    setCropMode(false);
    renderPdfFigures();
    pdfStatus('');
    await renderPdfPage();
  } catch (e) {
    pdfState = null;
    $('#pdf-doc').hidden = true;
    pdfStatus('Could not read that PDF (' + e.message + ')', true);
  }
}

function clearPdf(){
  pdfState = null;
  $('#pdf-doc').hidden = true;
  $('#pdf-upload').value = '';
  pdfStatus('');
  renderPdfFigures();
}

async function renderPdfPage(){
  if (!pdfState) return;
  const page = await pdfState.doc.getPage(pdfState.pageNum);
  const viewport = page.getViewport({ scale: 1.4 });
  pdfState.page = page;
  pdfState.viewport = viewport;
  const canvas = $('#pdf-page-canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  $('#pdf-page-indicator').textContent = `Page ${pdfState.pageNum} / ${pdfState.numPages}`;
  $('#pdf-prev').disabled = pdfState.pageNum <= 1;
  $('#pdf-next').disabled = pdfState.pageNum >= pdfState.numPages;
}

async function gotoPdfPage(delta){
  if (!pdfState) return;
  const n = clamp(pdfState.pageNum + delta, 1, pdfState.numPages);
  if (n === pdfState.pageNum) return;
  pdfState.pageNum = n;
  pdfState.highResCanvas = null;
  setCropMode(false);
  await renderPdfPage();
}

function setCropMode(on){
  if (!pdfState) on = false;
  if (pdfState) pdfState.cropMode = on;
  $('#pdf-crop-mode').classList.toggle('primary', on);
  $('#pdf-page-wrap').classList.toggle('crop-mode', on);
  $('#pdf-crop-box').hidden = true;
}

/* matrix helpers for tracking the content-stream transform (CTM) while scanning
   a page's operator list, so an image XObject's unit-square footprint can be
   mapped onto the rendered page canvas */
function mat2mul(m1, m2){
  return [
    m1[0]*m2[0] + m1[1]*m2[2],
    m1[0]*m2[1] + m1[1]*m2[3],
    m1[2]*m2[0] + m1[3]*m2[2],
    m1[2]*m2[1] + m1[3]*m2[3],
    m1[4]*m2[0] + m1[5]*m2[2] + m2[4],
    m1[4]*m2[1] + m1[5]*m2[3] + m2[5],
  ];
}
function mat2apply(m, x, y){
  return [m[0]*x + m[2]*y + m[4], m[1]*x + m[3]*y + m[5]];
}

/* find the on-canvas bounding boxes of every image XObject painted on a page,
   by replaying its operator list and tracking the transform stack */
function findImageBoxes(opList, viewport){
  const OPS = window.pdfjsLib.OPS;
  const boxes = [];
  let ctm = viewport.transform.slice();
  const stack = [];
  for (let i = 0; i < opList.fnArray.length; i++){
    const fn = opList.fnArray[i], args = opList.argsArray[i];
    switch (fn){
      case OPS.save: stack.push(ctm.slice()); break;
      case OPS.restore: ctm = stack.pop() || ctm; break;
      case OPS.transform: ctm = mat2mul(args, ctm); break;
      case OPS.paintImageXObject:
      case OPS.paintImageMaskXObject:
      case OPS.paintInlineImageXObject: {
        const pts = [[0,0],[1,0],[0,1],[1,1]].map(([x,y]) => mat2apply(ctm, x, y));
        const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
        boxes.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
        break;
      }
    }
  }
  return boxes;
}

/* crop a region of a rendered page canvas into a standalone figure, capping its
   resolution so the resulting data URL stays a reasonable size */
function cropCanvasRegion(srcCanvas, box, pageNum, maxDim = 1600){
  const x = Math.max(0, Math.round(box.x)), y = Math.max(0, Math.round(box.y));
  const w = Math.min(srcCanvas.width - x, Math.round(box.w));
  const h = Math.min(srcCanvas.height - y, Math.round(box.h));
  if (w < 24 || h < 24) return null;
  const sc = maxDim > 0 ? Math.min(1, maxDim / Math.max(w, h)) : 1;
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w * sc));
  cv.height = Math.max(1, Math.round(h * sc));
  cv.getContext('2d').drawImage(srcCanvas, x, y, w, h, 0, 0, cv.width, cv.height);
  return { id: 'pdffig-' + uid(), src: cv.toDataURL('image/png'), title: `Page ${pageNum} figure`,
           page: pageNum, w: cv.width, h: cv.height, cutout: false, cutSrc: null };
}

async function autoExtractFigures(allPages){
  if (!pdfState) return;
  await ensurePdfJs();
  const pages = allPages ? Array.from({ length: pdfState.numPages }, (_, i) => i + 1) : [pdfState.pageNum];
  pdfStatus('Scanning for figures…');
  let found = 0;
  for (const pageNum of pages){
    const page = pageNum === pdfState.pageNum && pdfState.page ? pdfState.page : await pdfState.doc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 2 });
    const cv = document.createElement('canvas');
    cv.width = Math.round(viewport.width); cv.height = Math.round(viewport.height);
    await page.render({ canvasContext: cv.getContext('2d'), viewport }).promise;
    const opList = await page.getOperatorList();
    for (const box of findImageBoxes(opList, viewport)){
      const fig = cropCanvasRegion(cv, box, pageNum);
      if (fig){ pdfState.figures.push(fig); found++; }
    }
  }
  renderPdfFigures();
  pdfStatus(found ? `Found ${found} figure${found === 1 ? '' : 's'}`
    : `No embedded images found on ${allPages ? 'this PDF' : 'this page'} — try "Crop a region" to select one yourself.`, !found);
}

/* ---------- manual crop: drag a rectangle over the rendered page ---------- */
function pdfCropPointerDown(e){
  if (!pdfState || !pdfState.cropMode) return;
  const canvas = $('#pdf-page-canvas');
  const wrap = $('#pdf-page-wrap');
  const rect = canvas.getBoundingClientRect();
  const start = { x: clamp(e.clientX - rect.left, 0, canvas.clientWidth), y: clamp(e.clientY - rect.top, 0, canvas.clientHeight) };
  const box = $('#pdf-crop-box');
  box.hidden = false;
  const update = (x, y) => {
    const cx = clamp(x - rect.left, 0, canvas.clientWidth), cy = clamp(y - rect.top, 0, canvas.clientHeight);
    const left = Math.min(start.x, cx), top = Math.min(start.y, cy);
    box.style.left = (left + canvas.offsetLeft) + 'px';
    box.style.top = (top + canvas.offsetTop) + 'px';
    box.style.width = Math.abs(cx - start.x) + 'px';
    box.style.height = Math.abs(cy - start.y) + 'px';
    return { left, top, w: Math.abs(cx - start.x), h: Math.abs(cy - start.y) };
  };
  update(e.clientX, e.clientY);
  const onMove = ev => update(ev.clientX, ev.clientY);
  const onUp = async ev => {
    wrap.removeEventListener('pointermove', onMove);
    wrap.removeEventListener('pointerup', onUp);
    const { left, top, w, h } = update(ev.clientX, ev.clientY);
    box.hidden = true;
    if (w < 8 || h < 8) return;
    // crop from the high-res canvas if available (scale 3), otherwise fall back to display canvas
    const src = pdfState.highResCanvas || canvas;
    const sx = src.width / canvas.clientWidth, sy = src.height / canvas.clientHeight;
    const fig = cropCanvasRegion(src, { x: left * sx, y: top * sy, w: w * sx, h: h * sy }, pdfState.pageNum, 0);
    if (!fig) return;
    pdfState.figures.push(fig);
    setCropMode(false);
    renderPdfFigures();
    if ($('#pdf-auto-cutout').checked){
      pdfStatus('Removing background…');
      await togglePdfFigureCutout(fig);
    }
    if ($('#pdf-auto-insert').checked){
      insertPdfFigure(fig);
    } else {
      pdfStatus('Figure added — click "Insert onto slide" below.');
      document.querySelector('#pdf-figures').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };
  wrap.addEventListener('pointermove', onMove);
  wrap.addEventListener('pointerup', onUp);
}

function renderPdfFigures(){
  const grid = $('#pdf-figures');
  grid.innerHTML = '';
  const figs = pdfState ? pdfState.figures : [];
  figs.forEach(fig => grid.appendChild(pdfFigureCell(fig)));
}

function pdfFigureToResult(fig){
  const src = (fig.cutout && fig.cutSrc) ? fig.cutSrc : fig.src;
  return { provider: 'local', id: fig.id, thumb: src, full: src, title: fig.title,
           author: '', authorUrl: '', license: '', licenseUrl: '', pageUrl: '', sourceName: 'PDF reading' };
}

function insertPdfFigure(fig){ insertImageFromResult(pdfFigureToResult(fig)); }

function removePdfFigure(id){
  if (!pdfState) return;
  pdfState.figures = pdfState.figures.filter(f => f.id !== id);
  renderPdfFigures();
}

async function togglePdfFigureCutout(fig){
  if (fig.cutout){ fig.cutout = false; renderPdfFigures(); return; }
  if (fig.cutSrc){ fig.cutout = true; renderPdfFigures(); return; }
  toast('Removing background…', 4000);
  try {
    fig.cutSrc = await cutoutWhiteBg(fig.src);
    fig.cutout = true;
    toast('Background removed');
  } catch (e) {
    toast('Could not remove the background for this figure');
  }
  renderPdfFigures();
}

function pdfFigureCell(fig){
  const cell = el('div', 'ip-cell');
  cell.title = `Page ${fig.page} figure — click "Insert" to add to the slide`;
  const imEl = new Image();
  imEl.src = (fig.cutout && fig.cutSrc) ? fig.cutSrc : fig.src;
  imEl.alt = fig.title;
  const wrap = el('div', 'ip-imgwrap');
  wrap.appendChild(imEl);
  cell.appendChild(wrap);
  cell.appendChild(el('span', 'ip-src', '', `Page ${fig.page}`));
  const meta = el('div', 'ip-meta');
  const insBtn = el('button', 'pdf-fig-insert btn small primary', '', '＋ Insert onto slide');
  insBtn.addEventListener('click', e => { e.stopPropagation(); insertPdfFigure(fig); });
  meta.appendChild(insBtn);
  const cut = el('span', 'pdf-fig-cut', '', fig.cutout ? '↺ original' : '✂ cutout');
  cut.addEventListener('click', e => { e.stopPropagation(); togglePdfFigureCutout(fig); });
  meta.appendChild(cut);
  const rm = el('span', 'ip-local-rm', '', '✕');
  rm.title = 'Remove from list';
  rm.addEventListener('click', e => { e.stopPropagation(); removePdfFigure(fig.id); });
  meta.appendChild(rm);
  cell.appendChild(meta);
  cell.draggable = true;
  cell.addEventListener('dragstart', e => {
    e.dataTransfer.setData('text/lf-image', JSON.stringify(pdfFigureToResult(fig)));
    e.dataTransfer.effectAllowed = 'copy';
  });
  return cell;
}

function bgResultCell(r, imEl){
  const cell = el('div', 'ip-cell');
  cell.title = `${r.title || 'Untitled'}\n${r.author} — ${r.sourceName}\n${r.license}\nClick to use as the deck background`;
  imEl.alt = r.title || '';
  const wrap = el('div', 'ip-imgwrap');
  wrap.appendChild(imEl);
  cell.appendChild(wrap);
  cell.appendChild(el('span', 'ip-src', '', r.sourceName));
  cell.appendChild(el('span', 'ip-add', '', '🖼 Use'));
  const meta = el('div', 'ip-meta');
  meta.innerHTML = `${escHTML(r.author)} · <span class="lic">${escHTML(r.license)}</span>`;
  cell.appendChild(meta);
  cell.addEventListener('click', () => setBackgroundFromResult(r));
  return cell;
}

let bgSearchToken = 0;
async function runBgSearch(){
  if (!guardDeck()) return;
  const q = $('#bg-query').value.trim();
  if (!q){ bgStatus('Type a search query first.'); return; }
  const provs = Object.keys(PROVIDERS).filter(k => PROVIDERS[k].ready());
  const token = ++bgSearchToken;
  $('#bg-results').innerHTML = '';
  bgStatus('Searching ' + provs.map(p => PROVIDERS[p].label).join(', ') + '…');

  const settled = await Promise.allSettled(provs.map(p => PROVIDERS[p].search(q)));
  if (token !== bgSearchToken) return;
  const lists = settled.map(s2 => s2.status === 'fulfilled' ? s2.value : []);
  const failedProvs = settled.map((s2, i) => s2.status === 'rejected' ? PROVIDERS[provs[i]].label : null).filter(Boolean);
  const merged = interleave(lists).slice(0, 48);

  if (!merged.length){
    bgStatus('No results.' + (failedProvs.length ? ` (${failedProvs.join(', ')} failed)` : ''), !!failedProvs.length);
    return;
  }

  const grid = $('#bg-results');
  const { shown, skipped } = await loadResultCells(grid, merged, bgResultCell,
    n => bgStatus(`${n} image${n === 1 ? '' : 's'}…`), () => token !== bgSearchToken);
  if (token !== bgSearchToken) return;
  bgStatus(`${shown} image${shown === 1 ? '' : 's'}`
    + (skipped ? ` · ${skipped} broken skipped` : '')
    + (failedProvs.length ? ` · ${failedProvs.join(', ')} failed` : ''));
}

function bgStatus(msg, isErr){
  const st = $('#bg-status');
  if (!msg){ st.hidden = true; return; }
  st.hidden = false;
  st.textContent = msg;
  st.classList.toggle('err', !!isErr);
}

const setBackgroundFromResult = r => picBusy(state.deck, () => 1, () => setBackgroundNow(r));
async function setBackgroundNow(r){
  if (!guardDeck()) return;
  checkpoint();
  toast('Setting background…', 6000);
  let src = r.full;
  try { await loadImageDim(src); }
  catch (e) {
    src = r.thumb;
    try { await loadImageDim(src); }
    catch (e2) { toast('That image failed to load — skipped'); return; }
  }
  state.deck.background = {
    src, blur: +$('#bg-blur').value || 0,
    dark: (await imageAvgLum(src)) < 0.5,    // pick light vs dark text to match the photo
    attr: { title: r.title, author: r.author, authorUrl: r.authorUrl, license: r.license,
            licenseUrl: r.licenseUrl, pageUrl: r.pageUrl, sourceName: r.sourceName },
  };
  showBgCurrent();
  refreshAll();
  toast('Background set' + (r.author ? ` — ${r.author} / ${r.sourceName}` : ''));

  // Unsplash API guidelines: report the download
  if (r.provider === 'unsplash' && r.downloadLocation && settings.unsplashKey){
    fetch(r.downloadLocation, { headers: { Authorization: 'Client-ID ' + settings.unsplashKey } }).catch(() => {});
  }
  // embed as data-URL so exports are self-contained
  await embedImage(state.deck.background);
  showBgCurrent();
  refreshAll();
}

function syncPhotoText(){
  const d = state.deck, on = !!(d && d.background && d.background.src);
  $('#bg-text').value = (d && d.photoText) || 'match';
  const s = cur(), f = d ? (d.photoFade != null ? d.photoFade : on && s ? photoFade(d, palette(d), isDark(s), false) : 0.6) : 0.6;
  $('#bg-fade').value = Math.round(f * 100);
  $('#bg-fade-val').textContent = Math.round(f * 100) + '%' + (d && d.photoFade == null ? ' (automatic)' : '');
  $('#bg-fade').disabled = $('#bg-fade-auto').disabled = !!(d && d.photoText === 'off');
}
/* reflect deck.background / deck.frame in the Background tab controls */
function showBgCurrent(){
  const bg = state.deck && state.deck.background;
  const box = $('#bg-current');
  if (!bg || !bg.src){ box.hidden = true; }
  else {
    box.hidden = false;
    $('#bg-current-img').src = bg.src;
    const a = bg.attr || {};
    $('#bg-current-attr').innerHTML = a.author
      ? `${escHTML(a.author)} · <span class="lic">${escHTML(a.license || '')}</span>` : '';
  }
  const blur = bg ? (bg.blur || 0) : 8;
  $('#bg-blur').value = blur;
  $('#bg-blur-val').textContent = blur + 'px';
  $('#bg-frame').checked = !!(state.deck && state.deck.frame);
  $('#bg-plain-labels').checked = !!(state.deck && state.deck.labelStyle === 'plain');
  $('#bg-open-bottom').checked = !!(state.deck && state.deck.bottomStyle === 'open');
  $('#bg-carry-roots').checked = !!(state.deck && state.deck.carryRoots);
  $('#bg-sharp-first').checked = !!(state.deck && state.deck.bgSharpFirst);
  $('#bg-first-only').checked = !!(state.deck && state.deck.bgFirstOnly);
  $('#bg-motion').checked = !!(state.deck && state.deck.motion);
  $('#bg-arrows').value = (state.deck && state.deck.arrows) || 'none';
  syncPhotoText();
  const textScaleVal = (state.deck && state.deck.textScale) || 1;
  $('#bg-textscale').value = textScaleVal;
  $('#bg-textscale-val').textContent = Math.round(textScaleVal * 100) + '%';
}

function fitRect(natW, natH, zone){
  const sc = Math.min(zone.w / natW, zone.h / natH);
  const w = Math.round(natW * sc), h = Math.round(natH * sc);
  return { x: Math.round(zone.x + (zone.w - w) / 2), y: Math.round(zone.y + (zone.h - h) / 2), w, h };
}

/* load + place + embed a search result onto a specific slide, as a
   self-contained data-URL. Returns the image object, or null if the image
   couldn't be loaded. No toasts, checkpoints, or rendering — callers handle UI. */
async function placeResultOnSlide(slide, r, at){
  // the slide is waiting for a bundle picture: this one takes its place, shape and all
  const miss = missingPictures(slide)[0];
  if (miss && at !== false && (!at || (miss.z && inBox(at, miss.z)))) return fillMissing(slide, miss, r);
  let src = r.full, dim;
  try { dim = await loadImageDim(src); }
  catch (e) {
    try { src = r.thumb; dim = await loadImageDim(src); }
    catch (e2) { return null; }
  }
  const im = {
    id: uid(), src, x: 0, y: 0, w: 0, h: 0, cutout: false, cutSrc: null,
    attr: { title: r.title, author: r.author, authorUrl: r.authorUrl, license: r.license,
            licenseUrl: r.licenseUrl, pageUrl: r.pageUrl, sourceName: r.sourceName },
  };
  im.altFor = imgFingerprint(im);   // baseline the alt to this photo, so a later swap is detected
  let place;
  if (at){
    const w = Math.min(380, dim.w);
    const h = Math.round(w * dim.h / dim.w);
    place = { x: Math.round(at.x - w / 2), y: Math.round(at.y - h / 2), w, h };
  } else {
    place = defaultImagePlacement(slide, dim.w, dim.h);
  }
  Object.assign(im, place);
  if (r.provider === 'textbook') im.border = true;   // textbook figures read as framed evidence
  slide.images.push(im);

  // Unsplash API guidelines: report the download
  if (r.provider === 'unsplash' && r.downloadLocation && settings.unsplashKey){
    fetch(r.downloadLocation, { headers: { Authorization: 'Client-ID ' + settings.unsplashKey } }).catch(() => {});
  }
  await embedImage(im);
  return im;
}

/* ---------- filling scene & profile slides ----------
   These layouts have several spots, each with its own subject: a scene's
   subjects, or a profile's main photo plus its oval insets. fillTargets() lists
   them; each gets its own image, placed in its spot and linked to its label.
   Scene photos are cut out (the "organism floating on the background" look,
   oval if that fails; textbook figures stay whole in a white frame). A profile's
   main photo is framed evidence and its insets are ovals. */
function fillTargets(slide){
  const subj = a => (a.subject || a.full || a.text || '').trim();
  if (effContentLayout(slide) === 'profile'){
    const z = profileZones(slide);
    const t = [{ kind: 'main', label: 'main photo', subject: (slide.figure || slide.headline || '').trim(),
                 zone: z.main, filled: !!profileMain(slide) }];
    slide.annotations.forEach((a, i) => t.push({ kind: 'inset', i, a, label: a.text, subject: subj(a),
      zone: z.insets[i % z.insets.length], filled: !!(a.img && slide.images.some(im => im.id === a.img)) }));
    return t;
  }
  if (effContentLayout(slide) === 'figureGrid'){
    // one captioned photo per point, in the grid's cells
    const zones = galleryZones(Math.max(slide.annotations.length, 1), slide.callout ? 430 : 500);
    return slide.annotations.map((a, i) => ({ kind: 'grid', i, a, label: a.text, subject: subj(a),
      zone: zones[i % zones.length], filled: !!(a.img && slide.images.some(im => im.id === a.img)) }));
  }
  const zones = sceneZonesFor(slide);
  return slide.annotations.map((a, i) => ({ kind: 'subject', i, a, label: a.text, subject: subj(a),
    zone: zones[i % zones.length], filled: !!sceneAnchor(slide, a, i) }));
}
function nextTarget(slide){ return fillTargets(slide).find(t => !t.filled && t.subject) || null; }
/* the image currently filling a target */
function targetImage(slide, t){
  if (t.kind === 'main') return profileMain(slide);
  if (t.kind === 'grid') return (t.a.img && slide.images.find(im => im.id === t.a.img)) || null;
  if (t.kind === 'inset') return (t.a.img && slide.images.find(im => im.id === t.a.img)) || null;
  return sceneAnchor(slide, t.a, t.i);
}
/* crop a cut-out to its visible pixels, so the organism fills its spot instead of
   floating small in the empty margin the background removal leaves behind */
function trimAlpha(src){
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight;
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0);
      let d;
      try { d = ctx.getImageData(0, 0, w, h).data; } catch (e){ return resolve({ src, w, h }); }
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2)
        if (d[(y * w + x) * 4 + 3] > 24){ if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) return resolve({ src, w, h });
      const pad = Math.round(Math.max(w, h) * 0.015);
      x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
      const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
      if (cw > w * 0.95 && ch > h * 0.95) return resolve({ src, w, h });   // nothing worth trimming
      const out = document.createElement('canvas'); out.width = cw; out.height = ch;
      out.getContext('2d').drawImage(cv, x0, y0, cw, ch, 0, 0, cw, ch);
      resolve({ src: out.toDataURL('image/png'), w: cw, h: ch });
    };
    img.onerror = reject;
    img.src = src;
  });
}
async function placeTarget(slide, r, t){
  let src = r.full, dim;
  try { dim = await loadImageDim(src); }
  catch (e){
    try { src = r.thumb; dim = await loadImageDim(src); } catch (e2){ return null; }
  }
  const im = { id: uid(), src, cutout: false, cutSrc: null,
    attr: { title: r.title, author: r.author, authorUrl: r.authorUrl, license: r.license,
            licenseUrl: r.licenseUrl, pageUrl: r.pageUrl, sourceName: r.sourceName },
    ...(t.kind === 'inset' ? { x: t.zone.x, y: t.zone.y, w: t.zone.w, h: t.zone.h } : fitRect(dim.w, dim.h, t.zone)) };
  im.altFor = imgFingerprint(im);
  await embedImage(im);
  if (t.kind === 'main'){ im.main = true; im.border = true; }          // the group's representative: framed
  else if (t.kind === 'inset') im.oval = true;                          // habitat / extreme / close-up: oval
  else if (t.kind === 'grid'){ if (r.provider === 'textbook') im.border = true; }   // grid cell: the photo as is
  else if (r.provider === 'textbook') im.border = true;                 // evidence: keep the figure whole
  else {
    try {
      const raw = await cutoutBestAvailable(im, {});
      try { im.cutSrc = await shrinkImage(raw, 1200, 0.88); } catch (e){ im.cutSrc = raw; }
      im.cutout = true;
      // fit the organism itself (not the empty margin around it) into its spot
      try { const tr = await trimAlpha(im.cutSrc); im.cutSrc = tr.src; Object.assign(im, fitRect(tr.w, tr.h, t.zone)); } catch (e){}
    } catch (e){ im.oval = true; }                                      // couldn't cut it out → oval vignette
  }
  if (t.a) t.a.img = im.id;
  slide.images.push(im);
  return im;
}
/* find, check and place an image for every empty spot on a scene / profile slide */
async function targetsFill(slide, { onProgress } = {}){
  const smart = !!settings.anthropicKey;
  let placed = 0, fromBook = 0;
  for (const t of fillTargets(slide)){
    if (fillCancelled) break;
    if (t.filled || !t.subject) continue;
    onProgress && onProgress(t.subject);
    let lib = [], web = [];
    const isMain = t.kind === 'main';
    const seed = isMain ? await slideSeedAsync(slide) : { primary: t.subject, alternates: [] };
    try { lib = (await Promise.all((await figLibMatchText(t.subject + (isMain ? ' ' + (slide.headline || '') : ''), isMain ? 4 : 2)).map(figLibResult))).filter(Boolean); } catch (e){}
    try { web = (await fetchImages(seed.primary, { limit: 8, alts: seed.alternates })).results.slice(0, 5); } catch (e){}
    let order = [...lib, ...web];
    if (smart && order.length){
      // judge against this spot's own subject, with the slide as context
      const judge = isMain ? slide
        : { headline: t.subject, figure: `${t.subject} (one subject on a slide titled “${slide.headline || ''}”)`, annotations: [] };
      try { const v = await visionPick(judge, order); if (v) order = v.pick ? [v.pick] : []; } catch (e){}
    }
    for (const r of order){
      const im = await placeTarget(slide, r, t);
      if (im){ placed++; if (r.provider === 'textbook') fromBook++; break; }
    }
  }
  return { placed, fromBook };
}

function imageRole(im){
  return im.cutout ? 'organism' : im.oval ? 'place' : im.border ? 'evidence' : 'photo';
}

/* ---------- bottom lines: takeaways and cliffhangers ----------
   Hand-built decks end most slides on one big sentence: the takeaway, or a
   cliffhanger that pulls into the next slide ("…but the anatomy is even more
   fascinating!"). This writes one for every content slide missing its own,
   reading the whole deck so each line knows what comes next. */
const BOTTOM_SYS = `You write the closing line for slides in a university lecture deck. Each content slide ends with one big sentence at the bottom of the slide.

For every slide index listed under NEEDS, write ONE line (at most 12 words):
- Usually the slide's single takeaway, in plain, lively language. Examples: "~1000 species, spiny algae and coral grazers", "They transition from bilateral to radial symmetry as adults".
- When the NEXT slide turns the story (answers a question this slide raises, reveals a twist, or goes a layer deeper), write a cliffhanger that leads into it instead, starting or ending with "…". Examples: "…luckily, there is a clue in their development!", "Despite this …", "…but the anatomy is even more fascinating!". Use cliffhangers for roughly one slide in four, at real turns in the story, never on two slides in a row.
- Use only facts present in the slides. No em dashes. No quotation marks around the line.

Reply with ONLY a JSON object mapping each NEEDS index to its line, like {"3": "…", "7": "…"}.`;

/* ---------- roots & pronunciation, written for the whole deck ---------- */
const ROOTS_SYS = `You add language support to a university lecture deck: the Greek or Latin roots of technical terms, and pronunciation guides for hard names.

For the slides listed, decide:
- "roots": ONLY on the slide where a technical term or a group's formal name is FIRST introduced (usually in the HEADLINE). Format: word (transliteration) 'meaning'; word (transliteration) 'meaning'. Write Greek roots in Greek script, e.g. ἐχῖνος (ekhînos) 'spine'; δέρμα (dérma) 'skin'. Latin roots in plain letters, e.g. radius 'ray'. Leave it out when unsure or when the term has no meaningful classical roots.
- "say": ONLY for hard-to-pronounce formal names in the HEADLINE (taxa, anatomical terms), as hyphenated syllables with the stressed syllable in capitals, e.g. "as-ter-OY-dee-uh". Leave it out for ordinary words.
Be accurate: a wrong etymology is worse than none.

Reply with ONLY a JSON object keyed by slide index, including only slides that need something, e.g. {"4": {"roots": "...", "say": "..."}, "9": {"say": "..."}}.`;

async function writeRootsSay(){
  if (!guardDeck()) return;
  if (!settings.anthropicKey){ toast('Add your Anthropic API key in Settings (⚙) to add roots and pronunciation'); return; }
  const d = state.deck;
  const list = d.slides.map((s, i) => ({ i, type: s.type, headline: s.headline || '',
    labels: (s.annotations || []).map(a => a.text).filter(Boolean).slice(0, 6),
    hasRoots: !!s.roots, hasSay: !!s.say }))
    .filter(x => ['content', 'section'].includes(x.type) && !(x.hasRoots && x.hasSay));
  if (!list.length){ toast('Every slide already has roots and pronunciation'); return; }
  const btn = $('#btn-roots');
  btn.disabled = true;
  toast('Finding roots and pronunciations…', 60000);
  try {
    const raw = await anthropicMessage({ system: ROOTS_SYS, maxTokens: 3000,
      user: 'DECK: ' + (d.title || '') + '\nSLIDES:\n' + JSON.stringify(list) });
    const map = JSON.parse((raw.match(/\{[\s\S]*\}/) || [raw])[0]);
    checkpoint();
    let nR = 0, nS = 0;
    const asked = new Set(list.map(x => x.i));
    for (const [k, v] of Object.entries(map)){
      if (!asked.has(+k)) continue;                      // only slides we actually sent
      const s = d.slides[+k];
      if (!s || !v) continue;
      if (v.roots && !s.roots){ s.roots = String(v.roots).trim(); nR++; }
      if (v.say && !s.say){ s.say = String(v.say).trim().replace(/^\(\s*|\s*\)$/g, ''); nS++; }
    }
    if (nR && d.carryRoots == null) d.carryRoots = true;   // first run: carry roots through each topic
    commitChange();
    refreshAll();
    showBgCurrent();
    toast(`Added roots on ${nR} slide${nR === 1 ? '' : 's'} and ${nS} pronunciation${nS === 1 ? '' : 's'}. Undo (↶) if you'd rather not`, 7000);
  } catch (e){
    toast('Could not add roots (' + (e.message || 'error') + ')');
  } finally { btn.disabled = false; }
}

async function writeBottomLines(){
  if (!guardDeck()) return;
  if (!settings.anthropicKey){ toast('Add your Anthropic API key in Settings (⚙) to write bottom lines'); return; }
  const d = state.deck;
  const needs = [];
  const brief = d.slides.map((s, i) => {
    if (s.type === 'content' && !(s.callout && s.callout.trim())) needs.push(i);
    return { i, type: s.type, headline: s.headline || '',
      labels: (s.annotations || []).map(a => a.text).filter(Boolean).slice(0, 6),
      bottom: s.callout || '' };
  });
  if (!needs.length){ toast('Every content slide already has a bottom line'); return; }
  const btn = $('#btn-bottom-lines');
  btn.disabled = true;
  toast(`Writing ${needs.length} bottom line${needs.length === 1 ? '' : 's'}…`, 60000);
  try {
    const raw = await anthropicMessage({ system: BOTTOM_SYS, maxTokens: 3000,
      user: 'DECK: ' + (d.title || '') + '\nSLIDES:\n' + JSON.stringify(brief) + '\n\nNEEDS: ' + JSON.stringify(needs) });
    const map = JSON.parse((raw.match(/\{[\s\S]*\}/) || [raw])[0]);
    checkpoint();
    let n = 0;
    for (const i of needs){
      const line = map[i] || map[String(i)];
      const s = d.slides[i];
      if (line && s && !(s.callout && s.callout.trim())){ s.callout = deEmDash(String(line).trim()); n++; }
    }
    commitChange();
    refreshAll();
    toast(`Added ${n} bottom line${n === 1 ? '' : 's'}. Undo (↶) if you'd rather not`, 7000);
  } catch (e){
    toast('Could not write bottom lines (' + (e.message || 'error') + ')');
  } finally { btn.disabled = false; }
}

const insertImageFromResult = (r, at) => picBusy(state.deck, () => 1, () => insertImageNow(r, at));
async function insertImageNow(r, at){
  const s = cur();
  if (!s){ toast('Open a deck first'); return; }
  // on a scene slide, a clicked image fills the next empty subject (cut out, labelled)
  if (!at && isFillLayout(s) && nextTarget(s)){
    const t = nextTarget(s);
    checkpoint();
    toast(`Placing “${t.label}”${t.kind === 'subject' ? ' and cutting it out' : ''}…`, 15000);
    const im = await placeTarget(s, r, t);
    if (!im){ toast('That image failed to load — skipped'); return; }
    refreshAll();
    save();
    seedImagePanel();                    // point the panel at the next missing subject
    const next = nextTarget(s);
    toast(next ? `Placed. Next: “${next.label}”` : 'All spots filled');
    return;
  }
  checkpoint();
  toast('Inserting image…', 6000);
  const im = await placeResultOnSlide(s, r, at);
  if (!im){ toast('That image failed to load — skipped'); return; }
  if (!im.bundleSlot) im.border = $('#ip-border').checked;      // a bundle spot has its own frame
  refreshAll();
  toast('Image inserted' + (im.attr.author ? ` — ${im.attr.author} / ${im.attr.sourceName}` : ''));
  if ($('#ip-cutout').checked) await applyCutoutNow(im);
  if (cur() === s) renderEditor();
  refreshRailThumb(state.deck.slides.indexOf(s));
  save();
}

/* ================= missing bundle pictures =================
   A bundle picture that couldn't be loaded leaves a "Picture not loaded (VISUAL_N)" line in the
   speaker notes and an empty spot on the slide. These find those spots, work out what belongs
   there (the photo's own name tag, usually) and put a chosen picture in the same place and shape. */
const inBox = (p, z) => p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h;
function missingPictures(s){
  if (!s || !s.bundle || !/Picture not loaded \(VISUAL_/.test(s.notes || '')) return [];
  const out = [];
  for (const m of s.notes.matchAll(/Picture not loaded \(VISUAL_(\d+)\): ([^\n]*)/g)){
    const slot = +m[1], z = (s.bundle.zones || {})['visual_' + slot] || null, mid = z && { x: z.x + z.w / 2, y: z.y + z.h / 2 };
    // already filled, by us or by hand
    if (out.some(o => o.slot === slot) || s.images.some(im => im.bundleSlot === slot
      || (!im.bundleSlot && !im.callback && (!z || inBox(mid, im) || inBox({ x: im.x + im.w / 2, y: im.y + im.h / 2 }, z))))) continue;
    const url = (m[2].match(/^https?:\/\/\S+?(?=\.? Add it|\s|$)/) || [])[0] || '';
    const file = wikiFile(url) || (m[2].match(/no file named “([^”]+)”/) || [])[1] || '';
    const terms = [];
    const add = t => { t = stripFill(String(t || '')).replace(/\s+/g, ' ').trim(); if (t.length > 2 && !terms.some(x => x.toLowerCase() === t.toLowerCase())) terms.push(t); };
    if (z) (s.texts || []).filter(t => inBox(t, z)).forEach(t => add(t.text));
    add((m[2].match(/\(it should show: (.+?)\)\. Add one/) || [])[1]);
    add(file.replace(/\.\w+$/, '').replace(/\b(\d+|\d*px|jpe?g)\b/gi, ' '));
    const named = terms.length > 0;                 // we know what it should show, not just the slide's heading
    if (!named) add(keywordize(s.headline || ''));
    out.push({ slot, z, url, named, terms: terms.slice(0, 3) });
  }
  return out;
}
/* a photo put in later: its name tag gets the same dark backing as on every other slide */
function tagOnPhoto(s, im){
  if (im.cutout) return;
  for (const t of s.texts || []) if (!t.bg && t.italic && inBox(t, im)) Object.assign(t, { color: '#ffffff', bg: 'rgba(10,18,28,.66)' });
}
const missingCount = d => d && d.slides ? d.slides.reduce((n, s) => n + missingPictures(s).length, 0) : 0;
/* the picture is in: drop the "not loaded" line and credit what is really there */
function settleMissing(s, slot, credit){
  s.notes = s.notes.replace(new RegExp(`\\n*Picture not loaded \\(VISUAL_${slot}\\):[^\\n]*`), '').replace(/^\s+/, '');
  if (!credit) return;
  const line = `VISUAL_${slot}: ${credit}`, re = new RegExp(`(Image credits: (?:[^\\n]*; )?)VISUAL_${slot}: [^\\n]*?(?=; VISUAL_\\d+:|\\n|$)`);
  if (re.test(s.notes)) s.notes = s.notes.replace(re, (x, a) => a + line);
  else s.notes = (s.notes ? s.notes.replace(/\s+$/, '') + '\n\n' : '') + 'Image credits: ' + line;
}
async function fillMissing(s, miss, r){
  const credit = [r.title, r.author, r.sourceName].filter(Boolean).join(' / ') + (r.license ? ` (${r.license})` : '');
  let im = null;
  if (r.provider === 'textbook'){
    // a textbook figure is shown whole, not cropped to an oval
    im = { id: uid(), src: r.full, x: 0, y: 0, w: 0, h: 0, cutout: false, cutSrc: null, border: true, bundleSlot: miss.slot, attr: {} };
    let dim;
    try { dim = await loadImageDim(im.src); } catch (e){ return null; }
    Object.assign(im, miss.z ? fitRect(dim.w, dim.h, miss.z) : defaultImagePlacement(s, dim.w, dim.h));
    if (miss.z && miss.z.attrs && noShadow(miss.z.attrs.shadow)) im.flat = true;
    im.altFor = imgFingerprint(im);
    s.images.push(im);
    await embedImage(im);
  } else for (const src of [r.full, r.thumb]){
    if (!src || im) continue;
    try { im = await placeBundleAsset(s, { slot: miss.slot, src, alt: r.title || miss.terms[0] || '', cite: credit }); } catch (e){}
  }
  if (!im) return null;
  im.attr = { title: r.title, author: r.author, authorUrl: r.authorUrl, license: r.license, licenseUrl: r.licenseUrl, pageUrl: r.pageUrl, sourceName: r.sourceName };
  tagOnPhoto(s, im);
  settleMissing(s, miss.slot, credit);
  if (r.provider === 'unsplash' && r.downloadLocation && settings.unsplashKey)
    fetch(r.downloadLocation, { headers: { Authorization: 'Client-ID ' + settings.unsplashKey } }).catch(() => {});
  return im;
}
/* ---- choosing a stand-in for a dead link, without being asked ----
   Only when a picture's own title names the very thing that belongs there (every word of
   "Western meadowlark", or of "Sturnella neglecta"). It is marked autoPick until the teacher
   has said it's right; anything less certain stays missing. No AI calls. */
const PICK_STOP = new Set('a an the in on of at by to and or with under from into near its their photo picture image view closeup jpg jpeg png tif'.split(' '));
const PICK_NOT = /\b(maps?|range|distribution|eggs?|nests?|skulls?|skeletons?|museum|specimens?|stamps?|logos?|icons?|diagrams?|charts?|painting|illustrations?|drawings?|engraving|plate|books?|posters?|signs?|statues?|sculpture|toys?|cartoon|spectrogram|coins?|flags?|taxidermy)\b/gi;
const pickWords = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').split(' ')
  .filter(w => w.length > 1 && !PICK_STOP.has(w)).map(w => w.length > 3 ? w.replace(/(?<=[^s])s$/, '') : w);
function namesIt(title, terms){
  const have = new Set(pickWords(title.replace(/\.\w{3,4}$/, '')));
  for (const want of terms.flatMap(t => [t.replace(/\([^)]*\)/g, ' '), ...[...t.matchAll(/\(([^)]+)\)/g)].map(m => m[1])])){
    const w = [...new Set(pickWords(want))];
    if (w.length < 2 || !w.every(x => have.has(x))) continue;
    if ((title.replace(/_/g, ' ').match(PICK_NOT) || []).some(x => !want.toLowerCase().includes(x.toLowerCase()))) continue;       // an egg or a map of it won't do
    if (['western', 'eastern', 'northern', 'southern'].some(d => have.has(d) && !terms.some(t => t.toLowerCase().includes(d)))) continue;
    return true;
  }
  return false;
}
async function autoPickMissing(deck, until){
  let n = 0, silent = 0;
  for (const s of deck.slides) for (const m of missingPictures(s)){
    if (!m.named) continue;
    if (silent > 1 || Date.now() > until) return n;      // the picture sites aren't answering: leave the rest to the button
    let found = null;
    try { found = await withinTime(fetchImages(m.terms[0], { limit: 60, alts: m.terms.slice(1), provs: ['wikimedia', 'openverse'] }), 10000); } catch (e){}
    silent = found && found.failed.length < 2 ? 0 : silent + 1;
    const used = new Set(deck.slides.flatMap(x => x.images.map(im => im.attr && im.attr.pageUrl)).filter(Boolean));
    const fits = ((found && found.results) || []).filter(r => r.license && !/see file page|open license/i.test(r.license) && !used.has(r.pageUrl) && namesIt(r.title || '', m.terms)).slice(0, 3);
    for (const r of fits){
      const mark = im => { im.autoPick = m.terms[0]; };
      let im = null;
      try {
        const dim = await loadImageDim(r.full, 10000);
        if (Math.min(dim.w, dim.h) < 300) continue;
        im = await withinTime(fillMissing(s, m, r), 25000, mark);
      } catch (e){}
      if (im){ mark(im); n++; break; }
    }
    await sleepMs(400);
  }
  return n;
}
const toCheck = deck => ((deck && deck.slides) || []).flatMap((s, i) => (s.images || []).filter(im => im.autoPick).map(im => ({ s, i, im,
  miss: { slot: im.bundleSlot, z: (s.bundle && s.bundle.zones && s.bundle.zones['visual_' + im.bundleSlot]) || null, named: true, terms: [im.autoPick] } })));
/* right after a bundle's pictures are in: look them over and mend what can be mended */
async function autoFixPictures(deck, retry){
  let back = 0, picked = 0;
  const until = Date.now() + 40000;
  try {
    if (await findBadCuts(deck)) await repairCuts(deck);
    if (missingCount(deck)){
      if (retry && deck.slides.some(s => missingPictures(s).some(m => m.url && !(wikiFacts.get(wikiFile(m.url)) || {}).missing))){ await sleepMs(3000); back = await retryMissing(deck, until); }
      picked = await autoPickMissing(deck, until);
    }
  } catch (e){ console.warn('picture check', e); }
  return { back, picked };
}
const pickedNote = n => !n ? '' : `. ${n === 1 ? 'One picture had' : n + ' pictures had'} a wrong link, so LectureFlow chose ${n === 1 ? 'one' : 'them'} for you: click the “⚠” button on the left to confirm`;

/* the bundle's own links first: a renamed file, or a site that was only busy, may well work now */
async function retryMissing(deck, until = Infinity){
  const all = deck.slides.flatMap(s => missingPictures(s).filter(m => m.url).map(m => ({ s, m })));
  if (!all.length) return 0;
  wikiBusy = false;
  await lookUpWiki(all.map(x => x.m.url));
  let n = 0, bad = 0;
  for (const { s, m } of all){
    if (until < Infinity && (bad > 1 || Date.now() > until)) break;
    if ((wikiFacts.get(wikiFile(m.url)) || {}).missing || (state.deck !== deck && bundleLive !== deck)) continue;
    const cite = (s.notes.match(new RegExp(`VISUAL_${m.slot}: ((?!https?:)[^\\n]*?)(?=; VISUAL_\\d+:|\\n|$)`)) || [])[1] || '';
    let im = null;
    try { im = await withinTime(placeBundleAsset(s, { slot: m.slot, src: m.url, alt: m.terms[0] || '', cite }), 25000, late => { s.images = s.images.filter(x => x !== late); }); } catch (e){}
    if (im){ tagOnPhoto(s, im); settleMissing(s, m.slot, ''); n++; bad = 0; } else bad++;
  }
  return n;
}
let fixing = false;
async function openFixMissing(){
  const deck = state.deck;
  if (!deck || fixing) return;
  if (bundleLive === deck){ toast('Still loading this lecture’s pictures. Try again in a moment.', 4000); return; }
  fixing = true;
  const btn = $('#btn-fix-missing');
  btn.disabled = true; btn.textContent = 'Fixing pictures…';
  let back = 0, mended = 0;
  const work = picStart(deck, () => damaged(deck).length + missingCount(deck));
  try { checkpoint(); mended = await repairCuts(deck); back = await retryMissing(deck); }
  finally { picWork.delete(work); fixing = false; btn.disabled = false; }
  if (state.deck !== deck){ if (back || mended) await putDeck(deck); updateMissingBtn(); return; }
  if (back || mended){ refreshAll(); save(); measureSoon(); }
  updateMissingBtn();
  fillList = [...deck.slides.flatMap((s, i) => missingPictures(s).map(miss => ({ s, i, miss }))), ...toCheck(deck)].sort((a, b) => a.i - b.i);
  const did = [mended ? `${mended} figure${mended === 1 ? '' : 's'} restored` : '', back ? `${back} loaded from the bundle’s own link${back === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
  if (!fillList.length){ toast(did ? did + '. Every picture is in' : 'No pictures are missing', 6000); return; }
  if (did) toast(did + '. Pick the rest here.', 6000);
  fillPos = 0;
  showFillModal(true);
  loadFigLib().then(updateFigLibBadge);
  fillShow();
}
function showFillModal(missing){
  $('#fill-title').textContent = missing ? 'Fix pictures' : 'Fill figures';
  $('#fill-auto').hidden = missing;      // these are picked by eye: a wrong species is worse than a gap
  $('#fill-modal').showModal();
}
function updateMissingBtn(){
  const btn = $('#btn-fix-missing'), broken = missingCount(state.deck) + damaged(state.deck).length, n = broken + toCheck(state.deck).length;
  btn.hidden = !n;
  if (n && !fixing) btn.textContent = `⚠ ${broken ? 'Fix' : 'Check'} ${n} picture${n === 1 ? '' : 's'}`;
}

/* ================= batch "Fill figures" pass ================= */

function figureWorklist(){
  return state.deck.slides
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => isFillLayout(s)
      ? !!nextTarget(s)                                           // scenes/profiles: any spot still empty
      : !s.images.length && (s.figure || s.headline));
}
// instant, local seed (the smarter slideSeedAsync replaces it once ready)
function slideSeed(s){
  const cached = cachedSearchTerms(s);
  if (cached) return { primary: cached[0], alternates: cached.slice(1, 3) };
  const t = localSearchTerms(s);
  return t.length ? { primary: t[0], alternates: t.slice(1, 3) } : splitFigureTerms(s.figure || s.headline || '');
}

let fillList = [], fillPos = 0;

function openFillFigures(){
  if (!state.deck) return;
  fillList = figureWorklist();
  if (!fillList.length){ toast('Every slide already has an image'); return; }
  fillPos = 0;
  showFillModal(false);
  loadFigLib().then(updateFigLibBadge);
  fillShow();
}

function fillShow(){
  if (fillPos >= fillList.length){
    const fix = fillList.some(x => x.miss), left = missingCount(state.deck), look = toCheck(state.deck).length;
    closeFill();
    toast(!fix ? 'Done filling figures' : left ? `${left} picture${left === 1 ? ' is' : 's are'} still missing` : look ? `${look} picture${look === 1 ? '' : 's'} still to check` : 'Every picture is in');
    return;
  }
  const { s, i, miss, im } = fillList[fillPos];
  $('#fill-now').hidden = true;
  $('#fill-progress').textContent = `Slide ${i + 1} · ${fillPos + 1} of ${fillList.length}`;
  $('#fill-slidehead').textContent = s.headline || `Slide ${i + 1}`;
  const pos = fillPos;
  if (miss){
    if (im && im.autoPick && s.images.includes(im)){
      // chosen for you on import: keep it, or take another
      $('#fill-now').hidden = false;
      $('#fill-now-img').src = im.cutSrc || im.src;
      const at = im.attr || {};
      $('#fill-now-title').textContent = at.title || 'Untitled';
      $('#fill-now-by').textContent = [at.author, at.license, at.sourceName].filter(Boolean).join(' · ');
      const a = $('#fill-now-link'); a.hidden = !/^https?:/.test(at.pageUrl || ''); if (!a.hidden) a.href = at.pageUrl;
    } else if (!missingPictures(s).some(m => m.slot === miss.slot)){ $('#fill-grid').innerHTML = ''; fillStatus('This one is filled. Go on to the next with Skip.'); return; }
    $('#fill-slidehead').textContent = `${s.headline || `Slide ${i + 1}`} · should show: ${miss.terms[0] || 'a picture'}`;
    $('#fill-query').value = miss.terms[0] || '';
    fillSearch(miss.terms.slice(1));
    return;
  }
  if (isFillLayout(s)){
    // scenes and profiles are filled one spot at a time
    const all = fillTargets(s), t = all.find(x => !x.filled && x.subject);
    if (!t){ fillPos++; fillShow(); return; }
    $('#fill-slidehead').textContent = `${s.headline || `Slide ${i + 1}`} · ${all.indexOf(t) + 1} of ${all.length}: ${t.label}`;
    $('#fill-query').value = t.subject;
    fillSearch([]);
    return;
  }
  const quick = slideSeed(s);
  $('#fill-query').value = quick.primary;
  if (!cachedSearchTerms(s) && settings.anthropicKey) fillStatus('Working out what to search for…');
  slideSeedAsync(s).then(seed => {
    if (pos !== fillPos || !$('#fill-modal').open) return;
    $('#fill-query').value = seed.primary;
    fillSearch(seed.alternates);
  });
}

let fillToken = 0;
async function fillSearch(alts = []){
  const grid = $('#fill-grid'); grid.innerHTML = '';
  fillStatus('Searching…');
  const token = ++fillToken;
  const q = $('#fill-query').value.trim();
  if (!q){ fillStatus('Type a search term, or Skip this slide.'); return; }
  // textbook figures whose captions match come first, then the web
  const cur = fillList[fillPos] && fillList[fillPos].s;
  let lib = [];
  try { lib = (await Promise.all((await figLibMatchText(q + ' ' + ((cur && cur.headline) || ''), 3)).map(figLibResult))).filter(Boolean); } catch (e){}
  const web = await fetchImages(q, { limit: 9, alts });
  const results = [...lib, ...web.results], failed = web.failed;
  if (token !== fillToken) return;
  if (!results.length){
    fillStatus('No results.' + (failed.length ? ` (${failed.join(', ')} failed)` : '') + ' Try refining the search, or Skip.');
    return;
  }
  const { shown, skipped } = await loadResultCells(grid, results, fillCell,
    n => fillStatus(`${n} image${n === 1 ? '' : 's'}…`), () => token !== fillToken);
  if (token !== fillToken) return;
  fillStatus(`${shown} image${shown === 1 ? '' : 's'}${skipped ? ` · ${skipped} broken skipped` : ''}`);
}
function fillStatus(msg, isErr){
  const st = $('#fill-status');
  if (!msg){ st.hidden = true; return; }
  st.hidden = false;
  st.textContent = msg;
  st.classList.toggle('err', !!isErr);
}
function proseStatus(msg, isErr){
  const st = $('#prose-status');
  if (!msg){ st.hidden = true; return; }
  st.hidden = false;
  st.textContent = msg;
  st.classList.toggle('err', !!isErr);
}
function fillCell(r, imEl){
  return resultCell(r, imEl, () => fillAccept(r));
}
let fillPlacing = false;
const fillAccept = r => picBusy(state.deck, () => 1, () => fillAcceptNow(r));
async function fillAcceptNow(r){
  const { s, i, miss, im: old } = fillList[fillPos];
  if (miss){
    if (fillPlacing) return;
    fillPlacing = true;
    fillStatus('Placing…');
    try {
      checkpoint();
      if (!await fillMissing(s, miss, r)){ fillStatus('That picture would not load. Try another.', true); return; }
      if (old) s.images = s.images.filter(x => x !== old);
    } finally { fillPlacing = false; }
    refreshRailThumb(i); updateMissingBtn(); save();
    fillPos++; fillShow();
    return;
  }
  checkpoint();
  if (isFillLayout(s)){
    const t = nextTarget(s);
    fillStatus(t && t.kind === 'subject' ? 'Placing and cutting out…' : 'Placing…');
    const im = t ? await placeTarget(s, r, t) : null;
    if (!im){ toast('That image failed to load — try another'); fillStatus(''); return; }
    refreshRailThumb(i); save();
    fillShow();                         // next subject on this slide, or the next slide when done
    return;
  }
  const im = await placeResultOnSlide(s, r);
  if (!im){ toast('That image failed to load — try another'); return; }
  refreshRailThumb(i); save();
  fillPos++; fillShow();
}
function fillKeep(){
  const { im } = fillList[fillPos];
  if (im){ delete im.autoPick; updateMissingBtn(); save(); }
  fillPos++; fillShow();
}
function fillSkip(){ fillPos++; fillShow(); }
function fillBack(){ if (fillPos > 0){ fillPos--; fillShow(); } }
function closeFill(){
  fillCancelled = true;
  $('#fill-modal').close();
  refreshAll();
}

/* one-click fill: for every remaining slide, gather textbook figures (matched by
   caption) + web results, let a vision model pick the one that actually fits,
   and place it. A slide with no good match is left blank for a human rather
   than given a wrong picture. Without an API key it falls back to the old
   behaviour (first image that loads). */
let fillCancelled = false;
/* one image for a single-figure slide: textbook first, then the web, checked by AI when a key is set */
async function autoFillPlain(s){
  const smart = !!settings.anthropicKey;
  const seed = await slideSeedAsync(s);
  let lib = [], web = [];
  try { lib = (await Promise.all((await figLibMatches(s, 4)).map(figLibResult))).filter(Boolean); } catch (e){}
  try { web = (await fetchImages(seed.primary, { limit: 8, alts: seed.alternates })).results.slice(0, smart ? 5 : 6); } catch (e){}
  if (fillCancelled) return null;
  let order = [...lib, ...web];
  if (smart && order.length){
    try {
      const v = await visionPick(s, order);
      if (v) order = v.pick ? [v.pick] : [];   // AI found nothing that fits → leave it for a human
    } catch (e){ /* vision call failed — fall back to the first image that loads */ }
  }
  for (const r of order){ const im = await placeResultOnSlide(s, r); if (im) return im; }
  return null;
}

const fillAuto = () => { let left = () => 1; return picBusy(state.deck, () => left(), () => fillAutoNow(f => { left = f; })); };
async function fillAutoNow(count){
  const btn = $('#fill-auto');
  btn.disabled = true;
  fillCancelled = false;
  checkpoint();
  const todo = fillList.slice(fillPos);
  const smart = !!settings.anthropicKey;
  let done = 0, placed = 0, fromBook = 0;
  const missed = [];
  count(() => fillCancelled ? 1 : todo.length - done);
  $('#fill-progress').textContent = `Auto-filling… 0 of ${todo.length}`;
  const one = async ({ s, i }) => {
    if (fillCancelled) return;
    if (isFillLayout(s)){
      const r = await targetsFill(s);
      if (fillCancelled) return;
      done++;
      $('#fill-progress').textContent = `Auto-filling… ${done} of ${todo.length}`;
      if (r.placed){ placed++; fromBook += r.fromBook ? 1 : 0; refreshRailThumb(i); }
      if (nextTarget(s)) missed.push(i + 1);
      return;
    }
    const im = await autoFillPlain(s);
    if (fillCancelled) return;
    done++;
    $('#fill-progress').textContent = `Auto-filling… ${done} of ${todo.length}`;
    if (im){
      placed++;
      if (im.attr && /^Textbook/.test(im.attr.sourceName || '')) fromBook++;
      refreshRailThumb(i);
    } else missed.push(i + 1);
  };
  try {
    // three slides at a time, so searches and vision checks overlap
    const queue = todo.slice();
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
      while (queue.length && !fillCancelled) await one(queue.shift());
    }));
    if (fillCancelled) return;
    save();
    closeFill();
    missed.sort((a, b) => a - b);
    let msg = `Filled ${placed} of ${todo.length} slide${todo.length === 1 ? '' : 's'}`;
    if (fromBook) msg += ` (${fromBook} from your textbook)`;
    if (missed.length) msg += ` · no good match for slide${missed.length > 1 ? 's' : ''} ${missed.slice(0, 8).join(', ')}${missed.length > 8 ? '…' : ''}, pick those in Fill figures`;
    if (!smart) msg += ' · add an Anthropic key in Settings so each pick is checked by AI';
    toast(msg, 12000);
  } finally {
    btn.disabled = false;
  }
}

/* ================= ✨ Ask Claude =================
   Type an instruction in plain English ("turn this slide into a scene with three
   cut-out birds", "make the hawk photo bigger and put it on the left", "use a
   photo of an osprey diving instead"). Claude sees a text version of the deck
   (slides, labels, and each picture's position) plus, when a textbook is in the
   library, the most relevant pages of it, and answers with edit operations.
   They are applied as ONE undo step. New or rebuilt slides go through the normal
   outline parser; picture searches and auto-fill use the usual textbook-first,
   AI-checked search; new wording is fact-checked against the same pages. */

const ASK_SYS = `You are the editing assistant inside LectureFlow, an app a university biology teacher uses to build image-first lecture decks. The teacher types an instruction; you change the deck by returning edit operations. You never talk to the student audience, only edit the deck.

In fill-in decks, text inside [[double brackets]] is what the teacher writes on the board (students see a blank). Keep the brackets when you rewrite that text, and only add new ones if asked (1 to 3 per slide, 8 words or fewer each, never in headlines or notes).

You receive the deck as numbered slides (the numbers are the slide positions right now), which slide the teacher is looking at ("this slide" means that one), sometimes your last few exchanges with the teacher (so "make it shorter" refers back to them), and sometimes TEXTBOOK PAGES from the course textbook.

How LectureFlow slides work:
- TYPE is title, roadmap, section, content or takeaway. Section slides divide the lecture into parts ("Part 03 ..."); takeaway slides sum up. A slide marked "recap" is an automatic copy of the roadmap placed before a section; never edit or rebuild recap slides directly, use the "recaps" operation to regenerate them all.
- On content slides the LABELS are short annotations placed around the image (2-9 words each, not full sentences unless the teacher wants them). The CALLOUT is the one-sentence takeaway/bottom line shown at the bottom. FIGURE says what the main image shows. NOTES are speaker notes only the teacher sees.
- On a scene slide each label is one organism or object, cut out and floated on the slide, written "Label | exact species or object to picture". On a profile slide FIGURE is the big main photo and 2-3 labels are oval insets ("Label | what to picture").
- Slides are 1280 wide and 720 tall (x to the right, y down, from the top-left corner). Each picture is listed with its number on that slide, what it shows, its box (x, y, width × height), its style (photo, cut-out with the background removed, oval, framed) and the label it belongs to. The headline sits across the top (about y 40-130) and the callout along the bottom (about y 600-690); keep pictures clear of them unless asked.

Reply with ONLY a JSON object, no code fences, no commentary:
{"reply": "<one or two plain sentences telling the teacher what you changed, or answering their question>",
 "ops": [ ... ]}

Operations (slide numbers are the CURRENT positions shown to you; the app resolves them all against the deck as it was, so do not renumber after inserts or deletes):
- {"op":"edit","slide":N,"set":{...},"labels":[...],"notes_append":"...","fill":false}
    Change text or settings and keep the slide's pictures and label positions. "set" may contain any of: headline, callout, figure, notes, roots, say (strings; "" clears), type, layout, theme ("dark", "light" or "auto").
    "labels" (optional) is the complete new label list, in order, each a string, using "Label | subject" on scene/profile slides. Labels keep their positions by order.
    "notes_append" adds text to the end of the speaker notes (safer than rewriting notes you only see part of).
- {"op":"replace","slide":N,"outline":"<one or more slides in LectureFlow outline format>","keep_images":true,"fill":true}
    Rebuilds the slide's text and structure, for example to split it into several slides (give several in the outline). With "keep_images": true (the default, except when the new slide is a scene or profile) the old pictures move to the first new slide and are re-laid out to fit. Set it false when the old pictures no longer fit the new slide.
- {"op":"insert","after":N,"outline":"<slides in outline format>","fill":true}
    Adds new slides after slide N (0 = at the very start).
- {"op":"delete","slide":N}
- {"op":"move","slide":N,"after":M}   (M = 0 puts it first)
- {"op":"image","slide":N,"image":K, ...changes}
    Changes picture K on slide N. Any of: "x","y","w","h" (numbers; give only "w" or only "h" to resize keeping its shape), "place" ("left", "right", "center", "top", "bottom", "top-left", "top-right", "bottom-left", "bottom-right" or "full" for the whole slide), "scale" (e.g. 1.3 = 30% bigger, keeping its centre), "cutout" (true removes the background, false restores the photo), "oval" (true/false), "border" (true/false: white frame), "order" ("front" or "back"), "remove": true.
- {"op":"find_image","slide":N,"query":"<exact search, e.g. osprey diving for fish>","replace":K,"label":L,"cutout":false}
    Searches the textbook and the web for a specific picture, has it checked, and places the best match. "replace": K swaps picture K for it in the same spot and style. "label": L (on scene/profile slides) puts it in label L's spot. Leave both out to add it as a new picture. Use this when the teacher wants a particular photo; write the query as concretely as possible (exact species, behaviour, setting).
- {"op":"deck","set":{...}}   deck-wide settings: title, presenter, date, accent (ocean, forest, ember, plum, slate or indigo), motion (true/false: reveal labels one by one when presenting).
- {"op":"recaps"}   rebuild the automatic roadmap-recap slide before every section.

"fill": true means LectureFlow should find pictures for that slide afterwards, if it has none (textbook figures first, then the web, checked by AI, with cut-outs on scene slides). Use it on new or rebuilt content slides; for one specific picture use find_image instead.

Outline format for "replace" and "insert" (one slide per numbered block, numbered from 1 within that outline):
1. TYPE: content
   HEADLINE: Raptors hunt by sight
   LAYOUT: scene
   POINTS:
   - Peregrine falcon | peregrine falcon in flight
   - Osprey | osprey with fish
   CALLOUT: Eyesight, not smell, drives raptor hunting
   FIGURE: (what the central picture shows)
   NOTES: speaker notes
LAYOUT may be omitted (the default annotated layout: one big picture with labels around it) or be one of: scene, profile, comparison, table, timeline, quote, statement, gallery, cinematic. Write equations as LaTeX in $...$.

Facts:
- When TEXTBOOK PAGES are given, base every factual claim you write (numbers, names, definitions, mechanisms) on them, and add the page to the speaker notes as "Source: p. N" (with notes_append, or NOTES in an outline). If the pages do not cover something the teacher asked for, write only what you are sure of and say in "reply" that it is not in the textbook pages, so the teacher can check it.
- Without textbook pages, never invent statistics, dates or citations; leave out anything you are not sure of and say so in "reply".

Rules:
- Do exactly what was asked and nothing more. Prefer "edit" over "replace", and "image" over "find_image", whenever that does the job.
- Keep the teacher's own wording and facts unless asked to change them.
- Match the style already in the deck: short labels, one-sentence callouts, no em dashes (use commas).
- If the instruction is a question rather than a change, answer it in "reply" with "ops": [].
- If the instruction is unclear or impossible, make no changes and say why in "reply".`;

let askHistory = [], askHistoryDeck = null, askBusy = false;

function askLabelLine(a, sceneLike){
  const t = (a.text || a.full || '').replace(/\s+/g, ' ').trim();
  return sceneLike && a.subject && a.subject !== t ? `${t} | ${a.subject}` : t;
}
function askImageStyle(im){
  return im.cutout ? 'cut-out' : im.oval ? 'oval' : im.border ? 'framed' : 'photo';
}
/* the deck as Claude sees it: compact, numbered, no image data */
function askDeckText(deck, curIdx){
  const out = [`DECK TITLE: ${deck.title || 'Untitled deck'}`];
  if (deck.presenter) out.push(`PRESENTER: ${deck.presenter}`);
  out.push(`ACCENT: ${deck.accent || 'indigo'} · MOTION: ${deck.motion ? 'on' : 'off'} · ${deck.slides.length} slides`, '');
  const roadmap = deck.slides.find(s => s.type === 'roadmap' && !s.recap);
  deck.slides.forEach((s, i) => {
    const here = i === curIdx ? '   <== THIS SLIDE (the one the teacher is looking at)' : '';
    if (s.recap){
      const stop = roadmap && roadmap.annotations[s.recapHighlight];
      out.push(`${i + 1}. recap (automatic roadmap copy${stop ? `, highlighting “${stop.text}”` : ''})${here}`, '');
      return;
    }
    const lay = s.type === 'content' ? (s.layout ? (LAYOUT_TO_OUTLINE[s.layout] || s.layout) : 'annotated (default)') : '';
    const theme = s.theme ? ` · ${s.theme}` : '';
    out.push(`${i + 1}. TYPE: ${s.type}${lay ? ' · LAYOUT: ' + lay : ''}${theme}${here}`);
    if (s.headline) out.push(`   HEADLINE: ${s.headline}`);
    if (s.say) out.push(`   SAY: ${s.say}`);
    if (s.roots) out.push(`   ROOTS: ${s.roots}`);
    if (s.annotations.length){
      const sceneLike = ['scene', 'profile'].includes(effContentLayout(s));
      out.push('   LABELS:');
      s.annotations.forEach((a, k) => out.push(`   ${k + 1}) ` + askLabelLine(a, sceneLike)));
    }
    if (s.callout) out.push(`   CALLOUT: ${s.callout}`);
    if (s.figure) out.push(`   FIGURE: ${s.figure}`);
    if (s.images.length){
      out.push('   PICTURES:');
      s.images.forEach((im, k) => {
        const what = (im.desc || (im.attr && im.attr.title) || 'picture').replace(/\s+/g, ' ').trim().slice(0, 70);
        const li = s.annotations.findIndex(a => a.img === im.id);
        out.push(`   [${k + 1}] ${what} · box ${Math.round(im.x)},${Math.round(im.y)} ${Math.round(im.w)}×${Math.round(im.h)} · ${askImageStyle(im)}`
          + (im.main ? ' · main photo' : '') + (li >= 0 ? ` · for label ${li + 1}` : '')
          + (im.attr && im.attr.sourceName ? ` · from ${im.attr.sourceName}` : ''));
      });
    } else if (s.type === 'content') out.push('   PICTURES: none yet');
    const notes = (s.notes || '').trim();
    if (notes){
      const lim = i === curIdx ? 4000 : 280;
      const n = notes.replace(/\s*\n\s*/g, ' / ');
      out.push(`   NOTES: ${n.length > lim ? n.slice(0, lim) + ' …(truncated)' : n}`);
    }
    out.push('');
  });
  return out.join('\n');
}

/* ---- the textbook pages most relevant to this request ----
   A deck planned from a reading uses that reading (all of it when it is short).
   Otherwise every textbook with text in the library is searched for the pages
   that best match the instruction and the slides it is about. */
const ASK_PAGE_CHARS = 3500, ASK_MAX_PAGES = 6;
async function askSource(deck, ask, focusSlides){
  try {
    await loadBooks();
    const books = (bookMeta || []).filter(b => b.hasText);
    if (!books.length) return null;
    const words = [ask, ...focusSlides.flatMap(s => [s.headline, s.figure, s.callout, ...s.annotations.map(a => a.full || a.text)])].join(' ');
    const q = figTerms(words);
    if (deck.source){
      const whole = await sourceText(deck.source.book, deck.source.from, deck.source.to);
      if (whole && whole.text.length <= 40000)
        return { label: `${deck.source.book}, pp. ${deck.source.from}–${deck.source.to}`, text: whole.text };
    }
    if (!q.size) return null;
    const pages = [];
    for (const b of books){
      if (deck.source && b.book !== deck.source.book) continue;
      const texts = await bookText(b.book);
      if (!texts) continue;
      let lo = 1, hi = texts.length;
      if (deck.source){ lo = clamp(pdfPageOf(b, deck.source.from), 1, texts.length); hi = clamp(pdfPageOf(b, deck.source.to), lo, texts.length); }
      for (let p = lo; p <= hi; p++){
        const t = texts[p - 1] || '';
        if (t.length < 200) continue;
        pages.push({ b, p, t, terms: figTerms(t) });
      }
    }
    if (!pages.length) return null;
    const df = new Map();
    for (const pg of pages) for (const t of q) if (pg.terms.has(t)) df.set(t, (df.get(t) || 0) + 1);
    const N = pages.length;
    for (const pg of pages){
      let sc = 0, hits = 0;
      for (const t of q){ const n = df.get(t); if (n && pg.terms.has(t)){ sc += Math.log(1 + N / n); hits++; } }
      pg.sc = hits >= 2 ? sc : 0;
    }
    const top = pages.filter(pg => pg.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, ASK_MAX_PAGES)
      .sort((a, b) => a.b.book.localeCompare(b.b.book) || a.p - b.p);
    if (!top.length) return null;
    const text = top.map(pg => `[${pg.b.book}, p. ${printedPage(pg.b, pg.p)}]\n${pg.t.slice(0, ASK_PAGE_CHARS)}`).join('\n\n');
    const bookNames = [...new Set(top.map(pg => pg.b.book))].join(', ');
    return { label: `${bookNames}, pp. ${top.map(pg => printedPage(pg.b, pg.p)).join(', ')}`, text };
  } catch (e){ return null; }
}

function askParse(raw){
  let t = (raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('Claude did not reply with changes');
  const j = JSON.parse(t.slice(a, b + 1));
  return { reply: String(j.reply || '').trim(), ops: Array.isArray(j.ops) ? j.ops : [] };
}

/* outline text → slides, without the title slide parseOutline adds on its own */
function askOutlineSlides(text){
  const body = String(text || '').replace(/^```[\w]*\n?|\n?```$/g, '').trim();
  if (!body) return [];
  const d = parseOutline('# __ask__\n\n' + body);
  return d.slides.filter(s => !(s.type === 'title' && s.headline === '__ask__'));
}

function askSetLabels(s, labels){
  const fix = settings.dedashOutline !== false ? deEmDash : (x => x);
  const sceneLike = ['scene', 'profile'].includes(effContentLayout(s));
  s.annotations = labels.map((raw, i) => {
    const [pt, subj] = String(raw).split(/\s+\|\s+/);
    const text = fix(pt.trim());
    const a = s.annotations[i] || { id: uid(), x: null, y: null };
    a.text = text; a.full = text; a.orig = text;
    if (subj) a.subject = fix(subj.trim());
    else if (!sceneLike) delete a.subject;
    return a;
  });
}

/* move the old slide's pictures onto its rebuilt version, re-laid out to fit */
function askCarryImages(from, to){
  if (!from.images.length) return;
  const keep = from.images.map(im => ({ ...im }));
  to.images = [];
  for (const im of keep){
    const nat = { w: im.w || 4, h: im.h || 3 };
    to.images.push(Object.assign(im, defaultImagePlacement(to, nat.w, nat.h)));
  }
  // labels that pointed at a carried picture keep pointing at it (same ids)
  if (['scene', 'profile'].includes(effContentLayout(to)))
    to.annotations.forEach((a, i) => { const im = to.images[i]; if (im && !to.annotations.some(o => o.img === im.id)) a.img = im.id; });
}

/* picture geometry and style changes; returns a cut-out job when one is asked for */
function askImageEdit(s, op){
  const im = s.images[(op.image | 0) - 1];
  if (!im) throw new Error(`no picture ${op.image} on that slide`);
  if (op.remove){
    s.images.splice(s.images.indexOf(im), 1);
    s.annotations.forEach(a => { if (a.img === im.id) delete a.img; });
    return null;
  }
  const num = v => typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && v.trim() && isFinite(+v) ? +v : null);
  const ratio = im.w && im.h ? im.h / im.w : 0.75;
  const x = num(op.x), y = num(op.y), w = num(op.w), h = num(op.h), sc = num(op.scale);
  if (sc && sc > 0){
    const cx = im.x + im.w / 2, cy = im.y + im.h / 2;
    im.w = Math.round(im.w * sc); im.h = Math.round(im.h * sc);
    im.x = Math.round(cx - im.w / 2); im.y = Math.round(cy - im.h / 2);
  }
  if (w && !h){ im.w = Math.round(w); im.h = Math.round(w * ratio); }
  else if (h && !w){ im.h = Math.round(h); im.w = Math.round(h / ratio); }
  else if (w && h){ im.w = Math.round(w); im.h = Math.round(h); }
  if (x !== null) im.x = Math.round(x);
  if (y !== null) im.y = Math.round(y);
  const place = String(op.place || '').toLowerCase().trim();
  if (place){
    const M = 40, top = 140, bottom = 590;               // keep clear of the headline and the callout
    if (place === 'full'){ Object.assign(im, { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H }); }
    else {
      const fitH = bottom - top;
      if (im.h > fitH){ im.w = Math.round(im.w * fitH / im.h); im.h = fitH; }
      const midX = Math.round((SLIDE_W - im.w) / 2), midY = Math.round(top + (fitH - im.h) / 2);
      im.x = /left/.test(place) ? M : /right/.test(place) ? SLIDE_W - M - im.w : midX;
      im.y = /^top/.test(place) ? top : /^bottom/.test(place) ? bottom - im.h : midY;
    }
  }
  // stay on the slide
  im.w = clamp(im.w, 40, SLIDE_W * 1.2); im.h = clamp(im.h, 40, SLIDE_H * 1.2);
  im.x = clamp(im.x, -im.w + 60, SLIDE_W - 60); im.y = clamp(im.y, -im.h + 60, SLIDE_H - 60);
  if (typeof op.oval === 'boolean') im.oval = op.oval;
  if (typeof op.border === 'boolean') im.border = op.border;
  if (op.order === 'front' || op.order === 'back'){
    s.images.splice(s.images.indexOf(im), 1);
    op.order === 'front' ? s.images.push(im) : s.images.unshift(im);
  }
  if (op.cutout === false) im.cutout = false;
  if (op.cutout === true && !im.cutout) return { kind: 'cutout', s, im };
  return null;
}

/* remove a picture's background and fit the organism into the same box */
async function askCutout(im){
  if (!im.cutSrc){
    const raw = await cutoutBestAvailable(im, {});
    try { im.cutSrc = await shrinkImage(raw, 1200, 0.88); } catch (e){ im.cutSrc = raw; }
    try { const tr = await trimAlpha(im.cutSrc); im.cutSrc = tr.src; Object.assign(im, fitRect(tr.w, tr.h, { x: im.x, y: im.y, w: im.w, h: im.h })); } catch (e){}
  }
  im.cutout = true; im.oval = false;
}

/* search for one specific picture, have it checked, and place it */
async function askFindImage(s, op){
  const query = String(op.query || '').trim();
  if (!query) return { ok: false, why: 'no search given' };
  let lib = [], web = [];
  try { lib = (await Promise.all((await figLibMatchText(query, 3)).map(figLibResult))).filter(Boolean); } catch (e){}
  try { web = (await fetchImages(query, { limit: 8 })).results.slice(0, 6); } catch (e){}
  let order = [...lib, ...web];
  if (!order.length) return { ok: false, why: `nothing found for “${query}”` };
  if (settings.anthropicKey){
    const judge = { headline: query, figure: `${query} (for a slide titled “${s.headline || ''}”)`, annotations: [] };
    try { const v = await visionPick(judge, order); if (v) order = v.pick ? [v.pick] : []; } catch (e){}
    if (!order.length) return { ok: false, why: `no good match for “${query}”` };
  }
  const old = op.replace ? s.images[(op.replace | 0) - 1] || null : null;
  const ann = op.label ? s.annotations[(op.label | 0) - 1] || null
    : old ? s.annotations.find(a => a.img === old.id) || null : null;

  // scene / profile slides: the picture goes into its label's (or the main photo's) own spot
  if (isFillLayout(s) && (ann || (old && old.main))){
    const oldIdx = old ? s.images.indexOf(old) : -1;
    const prev = ann && ann.img ? s.images.find(x => x.id === ann.img) : null;
    const gone = old || prev;
    if (gone){ s.images.splice(s.images.indexOf(gone), 1); s.annotations.forEach(a => { if (a.img === gone.id) delete a.img; }); }
    const t = fillTargets(s).find(t => ann ? t.a === ann : t.kind === 'main');
    if (t){
      t.filled = false;
      for (const r of order){
        const im = await placeTarget(s, r, t);
        if (im){
          if (oldIdx >= 0){ s.images.splice(s.images.indexOf(im), 1); s.images.splice(oldIdx, 0, im); }
          return { ok: true };
        }
      }
      if (gone) s.images.splice(Math.max(0, oldIdx), 0, gone);   // nothing loaded: put the old one back
      return { ok: false, why: `the pictures for “${query}” would not load` };
    }
  }
  for (const r of order){
    const im = await placeResultOnSlide(s, r, old ? false : null);      // false: a swap never lands in a missing picture's spot
    if (!im) continue;
    if (old){
      Object.assign(im, fitRect(im.w, im.h, { x: old.x, y: old.y, w: old.w, h: old.h }));
      if (!old.cutout && !im.cutout && !old.oval) Object.assign(im, { x: old.x, y: old.y, w: old.w, h: old.h });  // photos crop to fill the same box
      im.border = !!old.border || im.border; im.oval = !!old.oval; im.main = !!old.main;
      if (old.edge && !im.cutout) im.edge = true;
      if (old.shape && !im.cutout) im.shape = old.shape;
      if (old.wrap) im.wrap = true;
      if (old.flat) im.flat = true;
      s.images.splice(s.images.indexOf(im), 1);
      s.images.splice(s.images.indexOf(old), 1, im);
      s.annotations.forEach(a => { if (a.img === old.id) a.img = im.id; });
      if (old.cutout || op.cutout){ try { await askCutout(im); } catch (e){ im.oval = !!old.oval; } }
    } else {
      if (ann) ann.img = im.id;
      if (op.cutout){ try { await askCutout(im); } catch (e){} }
    }
    return { ok: true };
  }
  return { ok: false, why: `the pictures for “${query}” would not load` };
}

/* apply one batch of operations. Text and layout changes happen at once; picture
   searches and cut-outs come back as jobs to run afterwards. */
function askApply(deck, ops){
  const fix = settings.dedashOutline !== false ? deEmDash : (x => x);
  const idAt = deck.slides.map(s => s.id);               // positions as Claude saw them
  const byNum = n => { const id = idAt[(n | 0) - 1]; return id ? deck.slides.find(s => s.id === id) || null : null; };
  const posOf = id => deck.slides.findIndex(s => s.id === id);
  const changed = new Set(), wrote = new Set(), fill = [], jobs = [], errors = [];
  const lastAfter = {};                                   // keeps several inserts after one slide in order
  let recaps = false;

  for (const op of ops){
    if (!op || typeof op !== 'object') continue;
    try {
      if (op.op === 'edit'){
        const s = byNum(op.slide);
        if (!s){ errors.push(`no slide ${op.slide}`); continue; }
        if (s.recap){ errors.push(`slide ${op.slide} is an automatic recap`); continue; }
        const set = op.set || {};
        for (const k of ['headline', 'callout', 'figure', 'notes', 'roots', 'say'])
          if (typeof set[k] === 'string'){
            s[k] = k === 'notes' ? set[k] : fix(set[k].trim());
            if (k === 'headline' || k === 'callout') wrote.add(s.id);
          }
        if (set.type) s.type = normType(set.type);
        if ('layout' in set) s.layout = /^(auto|default|annotated|none)?$/i.test(String(set.layout || '').trim()) ? null : normLayoutName(set.layout);
        if ('theme' in set) s.theme = set.theme === 'dark' || set.theme === 'light' ? set.theme : null;
        if (Array.isArray(op.labels)){ askSetLabels(s, op.labels); wrote.add(s.id); }
        if (typeof op.notes_append === 'string' && op.notes_append.trim())
          s.notes = (s.notes ? s.notes.replace(/\s+$/, '') + '\n\n' : '') + op.notes_append.trim();
        changed.add(s.id);
        if (op.fill) fill.push(s.id);
      }
      else if (op.op === 'replace'){
        const s = byNum(op.slide);
        if (!s){ errors.push(`no slide ${op.slide}`); continue; }
        const fresh = askOutlineSlides(op.outline);
        if (!fresh.length){ errors.push(`slide ${op.slide}: empty rebuild`); continue; }
        if (s.theme) fresh.forEach(f => { if (f.type === s.type) f.theme = s.theme; });
        const first = fresh[0];
        const fillKind = first.type === 'content' && ['scene', 'profile'].includes(effContentLayout(first));
        const keep = op.keep_images === undefined ? !fillKind : !!op.keep_images;
        if (keep) askCarryImages(s, first);
        deck.slides.splice(posOf(s.id), 1, ...fresh);
        lastAfter[s.id] = lastAfter[first.id] = fresh[fresh.length - 1].id;
        idAt[idAt.indexOf(s.id)] = first.id;              // later ops on this number reach the new slide
        fresh.forEach(f => { changed.add(f.id); wrote.add(f.id); if (op.fill !== false && f.type === 'content') fill.push(f.id); });
      }
      else if (op.op === 'insert'){
        const fresh = askOutlineSlides(op.outline);
        if (!fresh.length){ errors.push('an insert came back empty'); continue; }
        const n = op.after | 0;
        let at;
        if (n <= 0) at = 0;
        else {
          const anchor = idAt[n - 1];
          const ref = (anchor && lastAfter[anchor]) || anchor;
          const p = ref ? posOf(ref) : -1;
          at = p >= 0 ? p + 1 : deck.slides.length;
        }
        deck.slides.splice(at, 0, ...fresh);
        if (n > 0 && idAt[n - 1]) lastAfter[idAt[n - 1]] = fresh[fresh.length - 1].id;
        fresh.forEach(f => { changed.add(f.id); wrote.add(f.id); if (op.fill !== false && f.type === 'content') fill.push(f.id); });
      }
      else if (op.op === 'delete'){
        const s = byNum(op.slide);
        if (!s) continue;
        if (deck.slides.length <= 1){ errors.push('cannot delete the last slide'); continue; }
        deck.slides.splice(posOf(s.id), 1);
        changed.delete(s.id); wrote.delete(s.id);
      }
      else if (op.op === 'move'){
        const s = byNum(op.slide);
        if (!s) continue;
        deck.slides.splice(posOf(s.id), 1);
        const n = op.after | 0;
        const p = n > 0 && idAt[n - 1] ? posOf(idAt[n - 1]) : -1;
        deck.slides.splice(n <= 0 ? 0 : (p >= 0 ? p + 1 : deck.slides.length), 0, s);
      }
      else if (op.op === 'image'){
        const s = byNum(op.slide);
        if (!s){ errors.push(`no slide ${op.slide}`); continue; }
        const job = askImageEdit(s, op);
        if (job) jobs.push(job);
        changed.add(s.id);
      }
      else if (op.op === 'find_image'){
        const s = byNum(op.slide);
        if (!s){ errors.push(`no slide ${op.slide}`); continue; }
        jobs.push({ kind: 'find', s, op });
        changed.add(s.id);
      }
      else if (op.op === 'deck'){
        const set = op.set || {};
        for (const k of ['title', 'presenter', 'date']) if (typeof set[k] === 'string') deck[k] = fix(set[k].trim());
        if (set.accent && PALETTES[set.accent]) deck.accent = set.accent;
        if (typeof set.motion === 'boolean') deck.motion = set.motion;
      }
      else if (op.op === 'recaps') recaps = true;
    } catch (e){ errors.push(e.message || 'an operation failed'); }
  }
  return { changed, wrote, fill: [...new Set(fill)], jobs, errors, recaps };
}

/* check the wording Claude just wrote against the textbook pages it was given */
async function askVerify(deck, ids, src){
  const list = deck.slides.map((s, i) => ({ s, i })).filter(x => ids.has(x.s.id) && !x.s.recap && ['content', 'section', 'takeaway'].includes(x.s.type))
    .map(({ s, i }) => ({ i, type: s.type, headline: s.headline || '', points: s.annotations.map(a => a.full || a.text).filter(Boolean), bottom: s.callout || '' }))
    .filter(x => x.points.length || x.bottom || x.headline);
  if (!list.length) return null;
  const raw = await anthropicMessage({ system: VERIFY_SYS, maxTokens: 3000,
    user: `SOURCE TEXT (${src.label}):\n${src.text}\n\nSLIDES:\n${JSON.stringify(list)}` });
  const arr = JSON.parse((raw.match(/\[[\s\S]*\]/) || [raw])[0]);
  const asked = new Set(list.map(x => x.i));
  const flagged = [];
  for (const r of arr){
    const s = deck.slides[r.i];
    if (!s || !asked.has(r.i)) continue;
    const status = ['ok', 'partly', 'unsupported', 'wrong'].includes(r.status) ? r.status : 'partly';
    s.ground = { status, pages: r.pages || '', issues: (r.issues || []).map(String).slice(0, 5), at: Date.now(), fp: groundFp(s) };
    if (status !== 'ok') flagged.push(r.i + 1);
  }
  return { checked: list.length, flagged };
}

/* a lecture built from a course plan: where it sits in the course */
function askCourseContext(deck){
  const link = deck.course;
  const c = link && typeof getCourse === 'function' ? getCourse(link.id) : null;
  if (!c) return '';
  const i = c.lectures.findIndex(l => l.id === link.lecture);
  if (i < 0) return '';
  const l = c.lectures[i];
  const prev = c.lectures.slice(0, i).reverse().find(x => x.kind === 'lecture');
  const next = c.lectures.slice(i + 1).find(x => x.kind === 'lecture');
  return [`THIS LECTURE IN THE COURSE “${c.title || 'Untitled course'}”: #${i + 1} “${l.title}”${l.pages ? ', textbook pp. ' + l.pages : ''}.`,
    l.objectives.length ? 'Its objectives: ' + l.objectives.join(' | ') : '',
    prev ? `Previous lecture: “${prev.title}”.` : '', next ? `Next lecture: “${next.title}”.` : ''].filter(Boolean).join('\n');
}

function askStatus(msg, { err = false, undo = false, busy = false } = {}){
  const box = $('#ask-status');
  box.hidden = !msg;
  box.classList.toggle('err', !!err);
  box.classList.toggle('busy', !!busy);
  $('#ask-msg').textContent = msg || '';
  $('#ask-undo').hidden = !undo;
}

async function askClaude(){
  const input = $('#ask-input');
  const ask = input.value.trim();
  if (!ask || askBusy || !state.deck) return;
  if (!settings.anthropicKey){ askStatus('Add your Anthropic API key in Settings (⚙) to use Ask Claude', { err: true }); return; }
  const deck = state.deck;
  if (askHistoryDeck !== deck.id){ askHistory = []; askHistoryDeck = deck.id; }
  askBusy = true;
  const unlock = () => { askBusy = false; input.disabled = false; $('#ask-go').disabled = false; };
  input.disabled = true; $('#ask-go').disabled = true;
  askStatus('Claude is working on it…', { busy: true });

  // the slides this request is probably about: the current one plus any named by number
  const named = [...ask.matchAll(/\bslides?\s+(\d+)/gi)].map(m => deck.slides[+m[1] - 1]).filter(Boolean);
  const src = await askSource(deck, ask, [cur(), ...named].filter(Boolean));
  const taste = loadTaste();
  const user = [
    askHistory.length ? 'YOUR LAST EXCHANGES WITH THE TEACHER (oldest first):\n' + askHistory.map(h => `Teacher: ${h.ask}\nYou: ${h.reply}`).join('\n') : '',
    taste && taste.profile ? "THE TEACHER'S USUAL STYLE (match it when you write slides):\n" + taste.profile : '',
    src ? `TEXTBOOK PAGES (${src.label}):\n${src.text}` : '',
    askCourseContext(deck),
    'THE DECK:\n' + askDeckText(deck, state.cur),
    `THE TEACHER IS LOOKING AT SLIDE ${state.cur + 1}.`,
    'INSTRUCTION: ' + ask,
  ].filter(Boolean).join('\n\n');
  let res;
  try {
    res = askParse(await anthropicMessage({ system: ASK_SYS, user, maxTokens: 8000 }));
  } catch (e){
    askStatus('Claude could not do that (' + (e.message || 'error') + ')', { err: true });
    unlock(); input.focus();
    return;
  }
  if (state.deck !== deck){ unlock(); return; }          // switched decks meanwhile
  askHistory.push({ ask, reply: res.reply || '(made changes)' });
  if (askHistory.length > 4) askHistory.shift();

  if (!res.ops.length){
    askStatus(res.reply || 'No changes were needed');
    unlock(); input.value = ''; input.focus();
    return;
  }

  const curId = (cur() || {}).id;
  checkpoint();
  checkpointHold = true;
  let r;
  try {
    r = askApply(deck, res.ops);
    migrateDeck(deck);
    if (r.recaps){ try { addRoadmapRecaps(); } catch (e){ r.errors.push('could not rebuild recaps'); } }
  } finally { checkpointHold = false; }
  // land on the first slide that changed (or stay put)
  const firstChanged = deck.slides.findIndex(s => r.changed.has(s.id));
  const stay = deck.slides.findIndex(s => s.id === curId);
  state.cur = clamp(firstChanged >= 0 ? firstChanged : (stay >= 0 ? stay : state.cur), 0, deck.slides.length - 1);
  $('#deck-title').value = deck.title || '';
  renderRail();
  selectSlide(state.cur);
  saveDeckNow();
  input.value = '';
  const base = res.reply || 'Done';
  const notes = [...r.errors.map(e => 'skipped: ' + e)];
  const show = (extra, busy) => askStatus([base, ...notes].join(' · ') + (extra ? ' · ' + extra : ''), { undo: true, busy });
  show('', false);
  const redraw = s => {
    if (state.deck !== deck) return;
    const i = deck.slides.indexOf(s);
    if (i >= 0) refreshRailThumb(i);
    if (i === state.cur) renderEditor();
  };

  // 1. specific pictures: searches and cut-outs, in order
  if (r.jobs.length){
    fillCancelled = false;
    let k = 0;
    await picBusy(deck, () => r.jobs.length - Math.max(0, k - 1), async () => {
    for (const job of r.jobs){
      k++;
      show(job.kind === 'find' ? `finding “${job.op.query}” (${k} of ${r.jobs.length})…` : `cutting out a picture (${k} of ${r.jobs.length})…`, true);
      try {
        if (job.kind === 'find'){
          const out = await askFindImage(job.s, job.op);
          if (!out.ok) notes.push(out.why);
        } else await askCutout(job.im);
      } catch (e){ notes.push(job.kind === 'find' ? `could not place “${job.op.query}”` : 'could not cut that picture out'); }
      redraw(job.s);
    }
    });
  }

  // 2. pictures for new or rebuilt slides, two at a time
  const todo = r.fill.map(id => deck.slides.find(s => s.id === id))
    .filter(s => s && s.type === 'content' && (isFillLayout(s) ? nextTarget(s) : !s.images.length));
  if (todo.length){
    fillCancelled = false;
    let done = 0, placed = 0;
    show(`finding pictures 0 of ${todo.length}…`, true);
    const queue = todo.slice();
    await picBusy(deck, () => todo.length - done, () => Promise.all(Array.from({ length: Math.min(2, queue.length) }, async () => {
      while (queue.length){
        const s = queue.shift();
        try {
          const ok = isFillLayout(s) ? (await targetsFill(s)).placed : !!(await autoFillPlain(s));
          if (ok) placed++;
        } catch (e){}
        done++;
        redraw(s);
        show(`finding pictures ${done} of ${todo.length}…`, true);
      }
    })));
    notes.push(`pictures found for ${placed} of ${todo.length} slide${todo.length === 1 ? '' : 's'}${placed < todo.length ? ' (pick the rest in the Images panel)' : ''}`);
  }

  // 3. fact-check the new wording against the textbook pages it was written from
  if (src && r.wrote.size && state.deck === deck){
    show('checking the new wording against the textbook…', true);
    try {
      const v = await askVerify(deck, r.wrote, src);
      if (v) notes.push(v.flagged.length
        ? `⚠ slide${v.flagged.length > 1 ? 's' : ''} ${v.flagged.join(', ')} ${v.flagged.length > 1 ? 'go' : 'goes'} beyond the textbook pages, see ✓ Check`
        : '✓ checked against the textbook');
    } catch (e){ notes.push('could not fact-check against the textbook'); }
  } else if (!src && r.wrote.size) notes.push('not fact-checked (no textbook with text in 📚 Textbook figures)');

  if (state.deck === deck){ save(); renderEditor(); renderRail(); show('', false); }
  unlock();
  input.focus();
}

/* ---------- vision check: which candidate actually fits this slide? ---------- */
const PICK_SYS = `You choose the image for one slide in a university lecture deck. You get the slide's text and several numbered candidate images, each with its source.

Pick the candidate that most clearly and accurately shows what the slide is about.
- It must depict the right subject: the exact species, organism, place, process or concept named. A different species, a generic stock photo, or an off-topic image is wrong.
- Textbook figures come from the course's own textbook. Prefer one when it genuinely matches (its diagrams and graphs are ideal for concept slides), but not over a clearly better photo of a named species.
- Avoid images dominated by watermarks, logos, big blocks of text, unrelated collages, or very low quality.
- If none is a reasonable match, pick 0. A blank figure is better than a wrong one.

Reply with ONLY JSON: {"pick": <candidate number, or 0>, "why": "<under 15 words>"}`;

/* a small base64 thumbnail for the vision call; falls back to letting the API fetch the URL */
async function visionImagePart(r){
  let src = r.thumb || r.full || '';
  try {
    if (!src.startsWith('data:')){
      const res = await fetch(src);
      if (!res.ok) throw new Error('fetch');
      src = await blobToDataURL(await res.blob());
    }
    const small = await shrinkImage(src, 420, 0.72);
    const m = small.match(/^data:(image\/(?:jpeg|png|gif|webp));base64,(.+)$/i);
    if (m) return { type: 'image', source: { type: 'base64', media_type: m[1].toLowerCase(), data: m[2] } };
  } catch (e){}
  const url = r.thumb || r.full || '';
  return /^https:/.test(url) ? { type: 'image', source: { type: 'url', url } } : null;
}

async function visionPick(slide, cands){
  const key = settings.anthropicKey;
  if (!key) return null;
  const head = [
    'SLIDE',
    slide.headline ? 'Headline: ' + slide.headline : '',
    slide.figure ? 'Intended figure: ' + slide.figure : '',
    (slide.annotations || []).length ? 'Labels: ' + slide.annotations.map(a => a.text).filter(Boolean).join('; ') : '',
    slide.callout ? 'Takeaway: ' + slide.callout : '',
  ].filter(Boolean).join('\n');
  const usable = [];
  for (const c of cands){
    const img = await visionImagePart(c);
    if (img) usable.push({ c, img });
  }
  if (!usable.length) return null;
  const call = async list => {
    const content = [{ type: 'text', text: head + '\n\nCANDIDATES' }];
    list.forEach((u, k) => {
      const c = u.c;
      const desc = c.provider === 'textbook'
        ? `${c.sourceName}${c.caption ? ', caption: ' + c.caption.slice(0, 300) : ', no caption found'}`
        : `Web image from ${c.sourceName || c.provider || 'search'}${c.title ? ', titled: ' + String(c.title).slice(0, 120) : ''}`;
      content.push({ type: 'text', text: `Candidate ${k + 1}: ${desc}` });
      content.push(u.img);
    });
    content.push({ type: 'text', text: 'Which candidate should go on this slide? JSON only.' });
    const res = await apiFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key,
        'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: 'claude-haiku-4-5', max_tokens: 150, system: PICK_SYS,
        messages: [{ role: 'user', content }] }),
    });
    if (!res.ok) throw new Error('API ' + res.status);
    const j = await res.json();
    const txt = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    const o = JSON.parse((txt.match(/\{[\s\S]*\}/) || [txt])[0]);
    const k = Math.round(+o.pick);
    return { pick: k >= 1 && k <= list.length ? list[k - 1].c : null, why: o.why || '' };
  };
  try { return await call(usable); }
  catch (e){
    // a URL the API couldn't fetch fails the whole request, so retry with only the embedded thumbnails
    const embedded = usable.filter(u => u.img.source.type === 'base64');
    if (embedded.length && embedded.length < usable.length) return await call(embedded);
    throw e;
  }
}

/* ================= textbook figure library =================
   A course textbook PDF is mined once: every embedded figure is cropped out with
   the caption printed beside it and stored in IndexedDB (one key per image plus
   a small index). Auto-fill and the Fill-figures grid search it by caption
   before going to the web. Persistent across decks and sessions. */

const FIGLIB_INDEX = 'figlib:index';
const figImgKey = id => 'figlib:img:' + id;
let figLib = null;                 // [{ id, book, page, caption, context, w, h }]
let figLibTok = null, figLibIdf = null;
let figLibBuilding = false, figLibCancel = false;

async function loadFigLib(){
  if (figLib) return figLib;
  try { figLib = JSON.parse((await IDB.get(FIGLIB_INDEX)) || '[]'); } catch (e){ figLib = []; }
  figLibTok = null;
  return figLib;
}
async function saveFigLib(){
  await IDB.set(FIGLIB_INDEX, JSON.stringify(figLib || []));
  figLibTok = null;
}

const FIG_STOP = new Set(('the and for with from that this which into onto over under their there these those they them than then were was are has have had its not but can may also such each between within about after before during while where when what how why who more most other some many much very used using use shown show shows figure fig table page chapter section example examples see note left right top bottom panel one two three').split(' '));
function figStem(w){ return (w.length > 4 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) ? w.slice(0, -1) : w; }
function figTerms(s){
  const out = new Set();
  for (const w of (s || '').toLowerCase().split(/[^a-z0-9]+/)){
    if (w.length < 3 || FIG_STOP.has(w) || /^\d+$/.test(w)) continue;
    out.add(figStem(w));
  }
  return out;
}
function figLibPrep(){
  if (figLibTok) return;
  figLibTok = new Map();
  const df = new Map();
  for (const f of figLib){
    const cap = figTerms(f.caption), ctx = figTerms(f.context);
    figLibTok.set(f.id, { cap, ctx });
    for (const t of new Set([...cap, ...ctx])) df.set(t, (df.get(t) || 0) + 1);
  }
  const N = figLib.length || 1;
  figLibIdf = new Map();
  for (const [t, n] of df) figLibIdf.set(t, Math.log(1 + N / n));
}
/* rank library figures against some text: a caption hit counts 3×, page text 1× */
async function figLibMatchText(text, n = 4){
  await loadFigLib();
  if (!figLib.length) return [];
  figLibPrep();
  const q = figTerms(text);
  if (!q.size) return [];
  const scored = [];
  for (const f of figLib){
    const tk = figLibTok.get(f.id);
    let sc = 0, capHits = 0;
    for (const t of q){
      const idf = figLibIdf.get(t);
      if (!idf) continue;
      if (tk.cap.has(t)){ sc += 3 * idf; capHits++; }
      else if (tk.ctx.has(t)) sc += idf;
    }
    if (capHits || sc >= 4) scored.push({ f, sc });
  }
  scored.sort((a, b) => b.sc - a.sc);
  return scored.slice(0, n).map(x => x.f);
}
function figLibMatches(slide, n = 4){
  return figLibMatchText([slide.figure, slide.headline, ...(slide.annotations || []).map(a => a.text)].join(' '), n);
}
async function figLibResult(f){
  const src = await IDB.get(figImgKey(f.id));
  if (!src) return null;
  await loadBooks();
  const meta = bookMeta.find(b => b.book === f.book);
  f = { ...f, page: printedPage(meta, f.page) };
  return { provider: 'textbook', id: f.id, thumb: src, full: src,
    title: f.caption || `Figure from p. ${f.page}`, caption: f.caption || '',
    author: f.book, authorUrl: '', license: 'Course textbook', licenseUrl: '', pageUrl: '',
    sourceName: `Textbook p. ${f.page}` };
}

/* ---- extraction ---- */
function clipBox(b, vp){
  const x = Math.max(0, b.x), y = Math.max(0, b.y);
  return { x, y, w: Math.min(vp.width, b.x + b.w) - x, h: Math.min(vp.height, b.y + b.h) - y };
}
/* figures are often painted as several touching tiles — union any that overlap */
function mergeBoxes(boxes){
  const pad = 6, out = boxes.map(b => ({ ...b }));
  for (let changed = true; changed;){
    changed = false;
    outer: for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++){
      const a = out[i], b = out[j];
      if (a.x - pad < b.x + b.w && b.x - pad < a.x + a.w && a.y - pad < b.y + b.h && b.y - pad < a.y + a.h){
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        out[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
        out.splice(j, 1);
        changed = true;
        break outer;
      }
    }
  }
  return out;
}
function quickHash(s){
  let h = 0;
  for (let i = 0; i < s.length; i += 53) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h + ':' + s.length;
}
/* page text as positioned lines (canvas coordinates, top-down) */
function pageLines(tc, viewport){
  const items = [];
  for (const it of tc.items){
    if (!it.str || !it.str.trim()) continue;
    const t = window.pdfjsLib.Util.transform(viewport.transform, it.transform);
    const h = Math.hypot(t[2], t[3]) || 12;
    items.push({ x: t[4], y: t[5], w: (it.width || 0) * viewport.scale, h, s: it.str });
  }
  items.sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const it of items){
    const L = lines[lines.length - 1];
    if (L && Math.abs(L.y - it.y) < Math.max(3, it.h * 0.5) && it.x - L.x1 < it.h * 3 && it.x >= L.x0){
      L.s += (it.x - L.x1 > it.h * 0.15 ? ' ' : '') + it.s;
      L.x1 = Math.max(L.x1, it.x + it.w);
    } else lines.push({ x0: it.x, x1: it.x + it.w, y: it.y, h: it.h, s: it.s });
  }
  return lines;
}
const CAP_RE = /^\s*(fig(ure)?|plate|photo|map|box|table)\.?\s*[\dIVX]+/i;
function captionRun(col, i, stopY){
  let s = '', prev = null;
  const first = col[i];
  for (; i < col.length; i++){
    const l = col[i];
    if (stopY != null && l.y > stopY) break;
    if (prev && l.y - prev.y > prev.h * 1.7) break;              // a paragraph gap ends the caption
    if (prev && Math.abs(l.h - first.h) > first.h * 0.12) break; // so does a switch back to body-size type
    s += (s ? ' ' : '') + l.s.trim();
    prev = l;
    if (s.length > 360) break;
  }
  return s;
}
/* the caption printed with a figure: a "Figure N…" line just below (or above) it,
   else the line or two directly underneath */
function captionFor(box, lines){
  const col = lines.filter(l => l.x1 > box.x - 20 && l.x0 < box.x + box.w + 20);
  const bottom = box.y + box.h;
  let i = col.findIndex(l => l.y > bottom - 4 && l.y < bottom + 220 && CAP_RE.test(l.s));
  if (i >= 0) return captionRun(col, i);
  i = col.findIndex(l => l.y > box.y - 160 && l.y < box.y + 4 && CAP_RE.test(l.s));
  if (i >= 0) return captionRun(col, i, box.y + 4);
  i = col.findIndex(l => l.y > bottom - 4 && l.y < bottom + 60);
  return i >= 0 ? captionRun(col, i).slice(0, 240) : '';
}
/* a margin caption on a single-figure page */
function loneCaption(lines){
  const cap = lines.find(l => CAP_RE.test(l.s));
  if (!cap) return '';
  const col = lines.filter(l => l.x0 < cap.x1 && l.x1 > cap.x0);
  return captionRun(col, col.indexOf(cap));
}

/* ---- the book's own text, chapters and printed page numbers ----
   Kept alongside the figures so the lecture planner can read a chapter and
   ground a lecture in it (citing the book's printed page numbers). */
const BOOKS_KEY = 'figlib:books';
const bookTextKey = b => 'figlib:text:' + b;
let bookMeta = null;          // [{ book, pages, offset, chapters: [{ title, start, end }] (PDF pages), hasText }]
async function loadBooks(){
  if (bookMeta) return bookMeta;
  try { bookMeta = JSON.parse((await IDB.get(BOOKS_KEY)) || '[]'); } catch (e){ bookMeta = []; }
  return bookMeta;
}
async function saveBooks(){ await IDB.set(BOOKS_KEY, JSON.stringify(bookMeta || [])); }
async function bookText(book){
  try { return JSON.parse((await IDB.get(bookTextKey(book))) || 'null'); } catch (e){ return null; }
}
function printedPage(meta, pdfPage){ return pdfPage + ((meta && meta.offset) || 0); }
function pdfPageOf(meta, printed){ return printed - ((meta && meta.offset) || 0); }
/* page text in reading order (pdf.js item order), with its own line breaks */
function readingText(tc){
  return tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : ' ')).join('')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
/* numbers printed in a page's header / footer lines (candidate page numbers) */
function edgeNumbers(lines){
  const edge = [...lines.slice(0, 2), ...lines.slice(-2)];
  const out = [];
  for (const l of edge){
    const t = l.s.trim();
    if (t.length > 70) continue;
    const m = t.match(/^(\d{1,4})\b/) || t.match(/\b(\d{1,4})$/);
    if (m) out.push(+m[1]);
  }
  return out;
}
/* printed = PDF page + offset: the most common difference between the numbers
   printed in headers/footers and the PDF page index, if it's consistent enough */
function pageOffset(edges){
  const count = new Map();
  let withNums = 0;
  edges.forEach((nums, i) => {
    if (!nums || !nums.length) return;
    withNums++;
    for (const d of new Set(nums.map(n => n - (i + 1)))) count.set(d, (count.get(d) || 0) + 1);
  });
  let best = 0, bestN = 0;
  for (const [d, n] of count) if (n > bestN){ best = d; bestN = n; }
  return (bestN >= 3 && bestN >= withNums * 0.25) ? best : 0;
}
/* chapters: the PDF's bookmarks when it has them, else "Chapter N" headings */
async function pdfChapters(doc, texts){
  let out = [];
  try {
    const ol = await doc.getOutline();
    if (ol && ol.length){
      const items = ol.length < 4 ? ol.flatMap(it => [it, ...(it.items || [])]) : ol;
      for (const it of items){
        let dest = it.dest;
        if (typeof dest === 'string') dest = await doc.getDestination(dest);
        if (!Array.isArray(dest) || !dest[0]) continue;
        const idx = await doc.getPageIndex(dest[0]);
        if ((it.title || '').trim()) out.push({ title: it.title.trim(), start: idx + 1 });
      }
    }
  } catch (e){}
  if (!out.length){
    const seen = new Set();
    const CH = /(?:^|\n)\s*(chapter|ch\.)\s+(\d{1,2}|[ivxlc]{1,6})\b([^\n]*)(?:\n([^\n]{3,80}))?/gi;
    texts.forEach((t, i) => {
      // a contents page lists several chapters; a contents line has dot leaders or ends in a page number
      if (((t || '').match(CH) || []).length > 1) return;
      CH.lastIndex = 0;
      const m = CH.exec((t || '').slice(0, 400));
      CH.lastIndex = 0;
      if (!m || /\.{2,}|\s\d{1,4}\s*$/.test(m[3] || '')) return;
      const num = m[2].toLowerCase();
      if (seen.has(num)) return;                        // a running header repeats the chapter on every page
      seen.add(num);
      const rest = (m[3] || '').replace(/^[\s:.\-–]+/, '').trim();
      out.push({ title: `Chapter ${m[2]}${rest ? ': ' + rest : (m[4] ? ': ' + m[4].trim() : '')}`, start: i + 1 });
    });
  }
  out.sort((a, b) => a.start - b.start);
  out = out.filter((c, i) => i === 0 || c.start !== out[i - 1].start);
  out.forEach((c, i) => { c.end = i + 1 < out.length ? Math.max(c.start, out[i + 1].start - 1) : texts.length; });
  return out;
}

async function addTextbookToLibrary(file, onStatus){
  if (figLibBuilding) return null;
  figLibBuilding = true;
  figLibCancel = false;
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e){}
  await loadFigLib();
  const book = file.name.replace(/\.pdf$/i, '').replace(/_+/g, ' ').trim() || 'Textbook';
  await removeBookFromLibrary(book);   // re-adding a book replaces its old figures
  let added = 0, fullPage = 0, pages = 0, doc = null;
  const seen = new Set();
  const texts = [], edges = [];
  try {
    await ensurePdfJs();
    doc = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    pages = doc.numPages;
    for (let p = 1; p <= doc.numPages; p++){
      if (figLibCancel) break;
      onStatus(`Page ${p} of ${doc.numPages} · ${added} figure${added === 1 ? '' : 's'} found…`);
      let page;
      try { page = await doc.getPage(p); } catch (e){ continue; }
      const viewport = page.getViewport({ scale: 2 });
      // the page's text: kept for the lecture planner, and for this page's captions
      let tc = null, lines = [];
      try { tc = await page.getTextContent(); } catch (e){}
      if (tc){
        texts[p - 1] = readingText(tc);
        try { lines = pageLines(tc, viewport); } catch (e){}
        edges[p - 1] = edgeNumbers(lines);
      }
      const pageArea = viewport.width * viewport.height;
      let boxes;
      try {
        boxes = mergeBoxes(findImageBoxes(await page.getOperatorList(), viewport).map(b => clipBox(b, viewport)))
          .filter(b => b.w >= 180 && b.h >= 130);           // drop icons, bullets, rules
      } catch (e){ continue; }
      if (boxes.some(b => b.w * b.h > pageArea * 0.8)){
        fullPage++;                                           // a scanned page, not a figure
        boxes = boxes.filter(b => b.w * b.h <= pageArea * 0.8);
      }
      if (!boxes.length){ page.cleanup(); continue; }
      const cv = document.createElement('canvas');
      cv.width = Math.round(viewport.width);
      cv.height = Math.round(viewport.height);
      await page.render({ canvasContext: cv.getContext('2d'), viewport }).promise;
      const pageText = lines.map(l => l.s).join(' ');
      for (const box of boxes){
        const fig = cropCanvasRegion(cv, box, p, 1100);
        if (!fig) continue;
        let src = fig.src;
        try { src = await shrinkImage(src, 1100, 0.82); } catch (e){}
        const h = quickHash(src);
        if (seen.has(h)) continue;                            // repeated logo / ornament
        seen.add(h);
        let caption = captionFor(box, lines);
        if (!caption && boxes.length === 1) caption = loneCaption(lines);
        const id = 'f' + uid();
        await IDB.set(figImgKey(id), src);
        figLib.push({ id, book, page: p, caption: caption.slice(0, 420),
          context: (caption ? pageText.replace(caption, '') : pageText).slice(0, 700), w: fig.w, h: fig.h });
        added++;
      }
      cv.width = cv.height = 0;
      page.cleanup();
      if (p % 10 === 0) await saveFigLib();                  // stopping or a crash keeps what's done
    }
  } finally {
    await saveFigLib();
    // the book's text, chapters and page numbering (whatever was read, even if stopped early)
    try {
      const read = texts.filter(t => t && t.trim()).length;
      for (let i = 0; i < pages; i++) if (texts[i] == null) texts[i] = '';
      const chapters = doc ? await pdfChapters(doc, texts) : [];
      await IDB.set(bookTextKey(book), JSON.stringify(texts));
      try { await IDB.set(bookPdfKey(book), file); } catch (e){}   // the PDF itself: course export cuts readings out of it
      await loadBooks();
      bookMeta = bookMeta.filter(b => b.book !== book);
      bookMeta.push({ book, pages, offset: pageOffset(edges), chapters, hasText: read > 0, textPages: read, at: Date.now() });
      await saveBooks();
    } catch (e){}
    figLibBuilding = false;
  }
  const meta = (bookMeta || []).find(b => b.book === book) || {};
  return { book, added, pages, fullPage, cancelled: figLibCancel, textPages: meta.textPages || 0, chapters: (meta.chapters || []).length };
}

async function removeBookFromLibrary(book){
  await loadFigLib();
  await loadBooks();
  if (bookMeta.some(b => b.book === book)){
    bookMeta = bookMeta.filter(b => b.book !== book);
    await saveBooks();
    try { await IDB.del(bookTextKey(book)); } catch (e){}
    try { await IDB.del(bookPdfKey(book)); } catch (e){}
  }
  const gone = figLib.filter(f => f.book === book);
  for (const f of gone){ try { await IDB.del(figImgKey(f.id)); } catch (e){} }
  if (gone.length){
    figLib = figLib.filter(f => f.book !== book);
    await saveFigLib();
  }
  return gone.length;
}

/* ---- library dialog ---- */
function figLibStatus(msg, err){
  const st = $('#figlib-status');
  st.hidden = !msg;
  st.textContent = msg || '';
  st.classList.toggle('err', !!err);
}
async function openFigLib(){
  await loadFigLib();
  await loadBooks();
  renderFigLibBooks();
  if (!figLibBuilding) figLibStatus('');
  $('#figlib-modal').showModal();
}
function renderFigLibBooks(){
  const ul = $('#figlib-books');
  ul.innerHTML = '';
  const byBook = new Map();
  for (const m of bookMeta || []) byBook.set(m.book, { n: 0, cap: 0 });
  for (const f of figLib || []){
    const b = byBook.get(f.book) || { n: 0, cap: 0 };
    b.n++;
    if (f.caption) b.cap++;
    byBook.set(f.book, b);
  }
  if (!byBook.size){
    ul.appendChild(el('li', '', 'border:none;color:#93a4b8;', 'No textbooks yet.'));
  }
  for (const [book, b] of byBook){
    const li = el('li');
    li.appendChild(el('span', 'dk-name', '', book));
    const m = (bookMeta || []).find(x => x.book === book);
    const textNote = m && m.hasText
      ? ` · text read${m.chapters && m.chapters.length ? `, ${m.chapters.length} chapters` : ''}`
      : ' · text not read yet (add it again to use it in Plan a lecture)';
    li.appendChild(el('span', 'dk-meta', '', `${b.n} figure${b.n === 1 ? '' : 's'}${textNote}`));
    const del = el('button', 'btn small danger', '', 'Remove');
    del.type = 'button';
    del.addEventListener('click', async () => {
      if (!confirm(`Remove “${book}” and its ${b.n} figures from the library? Figures already placed on slides stay.`)) return;
      await removeBookFromLibrary(book);
      renderFigLibBooks();
      updateFigLibBadge();
    });
    li.appendChild(del);
    ul.appendChild(li);
  }
}
function updateFigLibBadge(){
  const b = $('#fill-lib');
  if (!b) return;
  const n = figLib ? figLib.length : 0;
  b.textContent = n ? `📚 Textbook · ${n}` : '📚 Add textbook';
}
async function figLibAddFile(file){
  if (!file) return;
  if (figLibBuilding){ figLibStatus('Already reading a textbook — wait for it to finish'); return; }
  $('#figlib-add').disabled = true;
  $('#figlib-stop').hidden = false;
  try {
    const r = await addTextbookToLibrary(file, m => figLibStatus(m));
    if (!r) return;
    if (!r.added && r.fullPage > r.pages * 0.5)
      figLibStatus(`“${r.book}” looks like a scanned book (each page is one photo), so its figures can't be separated automatically. Use ✂ Crop in the image panel's Readings tab for the ones you need.`, true);
    else if (!r.added && r.textPages)
      figLibStatus(`Read the text of ${r.textPages} pages from “${r.book}”${r.chapters ? ` (${r.chapters} chapters)` : ''}. No photo figures found (graphs drawn as vector art aren't picked up; use ✂ Crop in the Readings tab for those).`);
    else if (!r.added)
      figLibStatus(`No photo figures found in “${r.book}”. Graphs drawn as vector art aren't picked up; use ✂ Crop in the Readings tab for those.`, true);
    else
      figLibStatus(`${r.cancelled ? 'Stopped — kept' : 'Added'} ${r.added} figures from “${r.book}”`
        + (r.textPages ? ` and read the text of ${r.textPages} pages${r.chapters ? ` (${r.chapters} chapters)` : ''}` : '')
        + '. Auto-fill checks these figures first, and Plan a lecture can build from its chapters.');
  } catch (e){
    figLibStatus('Could not read that PDF (' + (e.message || 'unknown error') + ')', true);
  } finally {
    $('#figlib-add').disabled = false;
    $('#figlib-stop').hidden = true;
    renderFigLibBooks();
    updateFigLibBadge();
  }
}

function defaultImagePlacement(slide, natW, natH){
  const i = slide.images.length;
  // a new photo on a re-arranged slide takes the old one's place
  if (slide.look && slide.look.cells){
    const c = slide.look.cells.find(c => !slide.images.some(m => Math.abs(m.x - c.x) < 8 && Math.abs(m.y - c.y) < 8));
    if (c) return c.edge ? { x: c.x, y: c.y, w: c.w, h: c.h, edge: true } : { ...fitRect(natW, natH, c), whole: true };
  } else
  if (slide.arr && slide.arr.kind === 'pictures'){
    const c = (slide.arr.cells || []).find(c => !slide.images.some(m => m.wrap && Math.abs(m.x - c.x) < 8));
    if (c) return { ...c, edge: true, wrap: true };
  } else if (slide.arr && slide.arr.spot && i === 0){
    if (slide.arr.kind === 'chart') return fitRect(natW, natH, slide.arr.spot);
    return { ...slide.arr.spot, edge: true, ...(SHAPES[slide.arr.kind] ? { shape: SHAPES[slide.arr.kind] } : {}) };
  } else if (slide.arr && i === 0) return slide.arr.kind === 'top' ? { x: 0, y: 0, w: 1280, h: STRIP_H, edge: true } : { x: 0, y: 0, w: FLIP_W, h: 720, edge: true };
  if (slide.type === 'content'){
    const L = contentLayout(slide, { withImage: true });
    if (L.fullBleed && i === 0) return { x: 0, y: 0, w: 1280, h: 720 };
    const zones = L.galleryZones || L.figZones || [{ ...FIGZONE }];
    if (i < zones.length) return fitRect(natW, natH, zones[i]);
    // more images than the layout's zones → tile into a grid sized to the count
    // (clean scene instead of an overlapping stagger); Re-layout re-tiles them all
    const g = galleryZones(i + 1);
    return fitRect(natW, natH, g[i] || g[g.length - 1]);
  }
  if (i === 0){
    if (slide.type === 'section')  return fitRect(natW, natH, { x: 770, y: 130, w: 420, h: 440 });
    if (slide.type === 'title')    return fitRect(natW, natH, { x: 880, y: 170, w: 330, h: 380 });
    return fitRect(natW, natH, { x: 800, y: 150, w: 400, h: 420 });
  }
  const w = 320, h = Math.round(w * natH / natW);
  return { x: 460 + (i % 4) * 34, y: 190 + (i % 4) * 30, w, h };
}

async function embedImage(im){
  if (im.src.startsWith('data:')){
    // Already embedded — compress it so it doesn't blow the storage quota
    try { im.src = await shrinkImage(im.src); } catch (e) {}
    return;
  }
  try {
    const res = await fetch(im.src);
    if (!res.ok) throw new Error('fetch failed');
    const blob = await res.blob();
    if (blob.size > 20 * 1024 * 1024) return;  // absurdly large — keep URL
    const raw = await blobToDataURL(blob);
    try { im.src = await shrinkImage(raw); }
    catch (e) { im.src = raw; }
  } catch (e) { /* CORS-blocked: keep remote URL; export will retry */ }
}

// Average perceived luminance (0-1) of an image — used to choose light vs dark
// text over a deck background photo so it stays readable on any photo.
function imageAvgLum(src){
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 24; c.height = 24;
        const x = c.getContext('2d');
        x.drawImage(img, 0, 0, 24, 24);
        const d = x.getImageData(0, 0, 24, 24).data;
        let sum = 0, n = 0;
        for (let i = 0; i < d.length; i += 4){ sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; n++; }
        resolve(n ? sum / n : 0.5);
      } catch (e) { resolve(0.5); }
    };
    img.onerror = () => resolve(0.5);
    img.src = src;
  });
}

// Pre-bake a CSS-style blur(blurPx) for export formats that can't filter live.
// blurPx is expressed in the 1280px-wide slide coordinate space (refW).
function blurImageDataURL(src, blurPx, refW = 1280){
  if (!blurPx) return Promise.resolve(src);
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || refW, h = img.naturalHeight || Math.round(refW * 9 / 16);
        const scaledBlur = blurPx * (w / refW);
        // blur an oversized copy, then crop the inset center so the soft
        // edges of the blur fall outside the cropped frame (matches the
        // overflow-hidden trick used for the live CSS background).
        const big = document.createElement('canvas');
        big.width = Math.round(w * 1.1); big.height = Math.round(h * 1.1);
        const bctx = big.getContext('2d');
        bctx.filter = `blur(${scaledBlur}px)`;
        bctx.drawImage(img, 0, 0, big.width, big.height);
        const out = document.createElement('canvas');
        out.width = w; out.height = h;
        out.getContext('2d').drawImage(big, Math.round(w * 0.05), Math.round(h * 0.05), w, h, 0, 0, w, h);
        resolve(out.toDataURL('image/jpeg', 0.88));
      } catch (e) { resolve(src); }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

/* ================= cutout (background removal) ================= */

const applyCutout = (im, opts) => picBusy(state.deck, () => 1, () => applyCutoutNow(im, opts));
async function applyCutoutNow(im, opts = {}){
  if (im.cutout){ im.cutout = false; return; }
  if (im.cutSrc){ im.cutout = true; return; }
  // HD pass requested but no usable paid key → fall back to free local, and say so
  if (opts.hd && !bestPaidCutout()){
    opts = { ...opts, hd: false };
    toast(settings.photoroomKey && isSandboxKey(settings.photoroomKey)
      ? 'That PhotoRoom key is a sandbox key — it watermarks every result, so it\'s skipped. Using the free local remover.'
      : 'No HD background-removal key set — using the free local remover.', 6000);
  }
  toast(opts.hd ? 'Removing background (HD)…' : 'Removing background…', 12000);
  try {
    const raw = await cutoutBestAvailable(im, opts);
    try { im.cutSrc = await shrinkImage(raw, 1200, 0.88); } catch (e) { im.cutSrc = raw; }
    im.cutout = true;
    toast('Background removed');
  } catch (e) {
    const crossOrigin = !im.src.startsWith('data:');
    toast(crossOrigin
      ? 'Could not remove the background (image is cross-origin — insert it onto the slide first to embed it)'
      : 'Background removal failed — please try again');
  }
}

/* sandbox PhotoRoom keys (prefixed "sandbox_") always stamp a watermark, so we
   never use one for real output — it's the usual source of watermarked cut-outs */
function isSandboxKey(k){ return /^sandbox_/i.test((k || '').trim()); }

/* the best paid HD remover the user has a *usable* key for, or null.
   Sandbox PhotoRoom keys are deliberately excluded (they watermark). */
function bestPaidCutout(){
  if (settings.removebgKey) return cutoutRemoveBg;
  if (settings.photoroomKey && !isSandboxKey(settings.photoroomKey)) return cutoutPhotoRoom;
  return null;
}

/* Default to the free, unlimited, watermark-free removers.
   Only reach for a paid API when the caller explicitly opts in to an HD pass
   AND a usable (non-sandbox) key exists; fall back to free if it fails.

   On the free path, route by background: a flat white/solid background gets the
   fast per-pixel remover (instant, crisp edges — ideal for diagrams and studio
   shots), while complex/photographic backgrounds get the in-browser ML model. */
async function cutoutBestAvailable(im, opts = {}){
  if (opts.hd){
    const paid = bestPaidCutout();
    if (paid){
      try { return await paid(im); } catch (e) { /* fall back to free */ }
    }
  }
  let bg = null;
  try { bg = await analyzeBackground(im.src); } catch (e){ /* unknown → ML */ }
  if (bg && bg.white){
    try { return await cutoutWhiteBg(im.src); } catch (e){ /* fall through to ML */ }
  } else if (bg && bg.uniform){
    try { return await cutoutLocal(im); } catch (e){ /* fill leaked → ML */ }
  }
  return await cutoutImgly(im);
}

/* Sample the image's border ring to decide how it should be cut out:
   `uniform` = the border is a single flat colour; `white` = that flat colour is
   near-white. Returns null when the pixels can't be read (cross-origin taint). */
function analyzeBackground(src){
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const S = 64, band = 6;
        const cv = document.createElement('canvas');
        cv.width = S; cv.height = S;
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, S, S);
        const d = ctx.getImageData(0, 0, S, S).data;
        const cols = [];
        let sr = 0, sg = 0, sb = 0;
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++){
          if (x >= band && x < S - band && y >= band && y < S - band) continue;  // border ring only
          const k = (y * S + x) * 4;
          cols.push([d[k], d[k + 1], d[k + 2]]);
          sr += d[k]; sg += d[k + 1]; sb += d[k + 2];
        }
        const n = cols.length, mr = sr / n, mg = sg / n, mb = sb / n;
        let varSum = 0;
        for (const c of cols){ const dr = c[0] - mr, dg = c[1] - mg, db = c[2] - mb; varSum += dr * dr + dg * dg + db * db; }
        const variance = varSum / n;
        const minMean = Math.min(mr, mg, mb), sat = Math.max(mr, mg, mb) - minMean;
        const uniform = variance < 400;
        resolve({ uniform, white: uniform && minMean > 225 && sat < 18 });
      } catch (e){ resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function cutoutRemoveBg(im){
  const fd = new FormData();
  if (im.src.startsWith('data:')) fd.append('image_file_b64', im.src.split(',')[1]);
  else fd.append('image_url', im.src);
  fd.append('size', 'auto');
  const res = await fetch('https://api.remove.bg/v1.0/removebg', {
    method: 'POST', headers: { 'X-Api-Key': settings.removebgKey }, body: fd,
  });
  if (!res.ok) throw new Error('remove.bg HTTP ' + res.status);
  return blobToDataURL(await res.blob());
}

async function cutoutPhotoRoom(im){
  let blob;
  if (im.src.startsWith('data:')){
    blob = await (await fetch(im.src)).blob();
  } else {
    const res = await fetch(im.src);
    if (!res.ok) throw new Error('Could not fetch image for PhotoRoom');
    blob = await res.blob();
  }
  const fd = new FormData();
  fd.append('image_file', blob, 'image.png');
  const res = await fetch('https://sdk.photoroom.com/v1/segment', {
    method: 'POST', headers: { 'x-api-key': settings.photoroomKey }, body: fd,
  });
  if (!res.ok) throw new Error('PhotoRoom HTTP ' + res.status);
  return blobToDataURL(await res.blob());
}

/* The free in-browser remover. Pinned to a known version and loaded as jsDelivr's
   browser-ready "+esm" bundle: the old unpinned dist/index.browser.js path no longer
   exists (404), which silently disabled cut-outs of anything not on a plain
   background. The model files come from the library's own default host. */
const IMGLY_URL = 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm';
let _imglyMod = null;
async function cutoutImgly(im){
  if (!_imglyMod){
    try { _imglyMod = await import(IMGLY_URL); }
    catch (e){ _imglyMod = null; throw e; }       // let a later attempt retry the download
  }
  let input;
  if (im.src.startsWith('data:')){
    input = await (await fetch(im.src)).blob();
  } else {
    input = im.src;
  }
  const blob = await _imglyMod.removeBackground(input);
  return blobToDataURL(blob);
}

/* fast white-background remover for PDF figures.
   Unlike the region-grower below, this works per-pixel: any pixel that is
   near-white with low saturation becomes transparent, with a short feather
   band for smooth edges. Perfect for textbook/paper pages where the background
   is reliably white and uses no API credits. */
function cutoutWhiteBg(src, thresh = 238){
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 1400;
        const sc = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * sc));
        const h = Math.max(1, Math.round(img.naturalHeight * sc));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const id = ctx.getImageData(0, 0, w, h);
        const d = id.data;
        const feather = 22;
        for (let i = 0; i < d.length; i += 4){
          const r = d[i], g = d[i+1], b = d[i+2];
          const mn = Math.min(r, g, b), sat = Math.max(r, g, b) - mn;
          if (mn >= thresh && sat < 22){
            d[i+3] = 0;
          } else if (mn >= thresh - feather && sat < 28){
            d[i+3] = Math.round(d[i+3] * (thresh - mn) / feather);
          }
        }
        ctx.putImageData(id, 0, 0);
        resolve(cv.toDataURL('image/png'));
      } catch (e) { reject(e); }
    };
    img.onerror = () => reject(new Error('image load failed'));
    img.src = src;
  });
}

/* built-in fallback background remover.
   Region-grows from the image border. A pixel joins the background when it is
   close to a neighbouring background pixel (local test → follows smooth
   gradients) AND not too far from the nearest border seed colour (global guard
   → stops the fill leaking into the subject through soft edges). This handles
   coloured and gently-varying backgrounds, not just flat white. The boundary
   is feathered for a clean edge. */
function cutoutLocal(im, opts = {}){
  const localTol = opts.localTol != null ? opts.localTol : 26;   // step-to-step similarity
  const globalTol = opts.globalTol != null ? opts.globalTol : 72; // distance from a seed colour
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxSide = 1400;
        const sc = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * sc));
        const h = Math.max(1, Math.round(img.naturalHeight * sc));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const id = ctx.getImageData(0, 0, w, h);
        const d = id.data;

        // Seed colours: average each of the four corner patches separately,
        // so multi-coloured / two-tone borders are all captured.
        const patch = Math.max(4, Math.round(Math.min(w, h) * 0.06));
        const seeds = [];
        const cornerAvg = (x0, y0) => {
          let r = 0, g = 0, b = 0, n = 0;
          for (let y = y0; y < y0 + patch && y < h; y++)
            for (let x = x0; x < x0 + patch && x < w; x++){
              const k = (y * w + x) * 4; r += d[k]; g += d[k+1]; b += d[k+2]; n++;
            }
          if (n) seeds.push([r / n, g / n, b / n]);
        };
        cornerAvg(0, 0); cornerAvg(w - patch, 0); cornerAvg(0, h - patch); cornerAvg(w - patch, h - patch);
        const nearSeed = (r, g, b) => {
          let best = 1e9;
          for (const s of seeds){
            const dr = r - s[0], dg = g - s[1], db = b - s[2];
            best = Math.min(best, dr * dr + dg * dg + db * db);
          }
          return best;
        };
        const gTolSq = globalTol * globalTol;
        const lTolSq = localTol * localTol;

        const state = new Uint8Array(w * h);   // 0 unknown, 1 background
        const queue = [];
        const seed = p => { if (!state[p]){ state[p] = 1; queue.push(p); } };
        const px = p => { const k = p * 4; return [d[k], d[k + 1], d[k + 2]]; };

        // start from every border pixel that is close to a seed colour
        for (let x = 0; x < w; x++){
          for (const p of [x, (h - 1) * w + x]){ const c = px(p); if (nearSeed(c[0], c[1], c[2]) <= gTolSq) seed(p); }
        }
        for (let y = 0; y < h; y++){
          for (const p of [y * w, y * w + w - 1]){ const c = px(p); if (nearSeed(c[0], c[1], c[2]) <= gTolSq) seed(p); }
        }
        while (queue.length){
          const p = queue.pop();
          const x = p % w, y = (p / w) | 0;
          const c = px(p);
          const consider = q => {
            if (state[q]) return;
            const cc = px(q);
            const dr = cc[0] - c[0], dg = cc[1] - c[1], db = cc[2] - c[2];
            if (dr * dr + dg * dg + db * db > lTolSq) return;          // local gradient step
            if (nearSeed(cc[0], cc[1], cc[2]) > gTolSq) return;        // global guard
            state[q] = 1; queue.push(q);
          };
          if (x + 1 < w) consider(p + 1);
          if (x - 1 >= 0) consider(p - 1);
          if (y + 1 < h) consider(p + w);
          if (y - 1 >= 0) consider(p - w);
        }

        // sanity-check: if >80% of pixels were marked background the fill
        // has leaked into the subject — reject instead of returning garbage
        let bgCount = 0;
        for (let i = 0; i < state.length; i++) bgCount += state[i];
        if (bgCount > w * h * 0.80) throw new Error('fill leaked — background too complex for built-in remover');

        // apply transparency, feathering pixels that border the kept subject
        for (let y = 0; y < h; y++){
          for (let x = 0; x < w; x++){
            const p = y * w + x;
            if (!state[p]) continue;
            let edge = false;
            if (x + 1 < w && !state[p + 1]) edge = true;
            else if (x - 1 >= 0 && !state[p - 1]) edge = true;
            else if (y + 1 < h && !state[p + w]) edge = true;
            else if (y - 1 >= 0 && !state[p - w]) edge = true;
            d[p * 4 + 3] = edge ? 90 : 0;   // soft halo on the boundary, fully clear inside
          }
        }
        ctx.putImageData(id, 0, 0);
        resolve(cv.toDataURL('image/png'));
      } catch (e) { reject(e); }   // canvas tainted (cross-origin, not embedded)
    };
    img.onerror = () => reject(new Error('image load failed'));
    img.src = im.src;
  });
}

/* ================= exports ================= */

function slidesHTML(deck){
  const n = deck.slides.length;
  let html = deck.slides.map((s, i) => renderSlide(s, deck, { index: i, total: n }).outerHTML).join('\n');
  const credits = renderCreditsSlide(deck);
  if (credits) html += '\n' + credits.outerHTML;
  return html;
}

/* Pictures being worked on right now: one entry per job, { deck, left() }, where left() is how many
   pictures that job still has to do. Exports wait for a deck's jobs, so no file goes out half done. */
const picWork = new Set();
function picStart(deck, left = () => 1){ const w = { deck, left }; picWork.add(w); return w; }
async function picBusy(deck, left, run){
  const w = picStart(deck, left);
  try { return await run(); } finally { picWork.delete(w); }
}
const picJobs = ids => [...picWork].filter(w => w.deck && ids.includes(w.deck.id));
/* resolves true when the pictures of these decks are finished (or the teacher said to export anyway),
   false when they cancelled. click: the export opens a window, which browsers only allow right after a click. */
let picWaiting = false;
function picturesReady(ids, { click = false, poster = false } = {}){
  if (!picJobs(ids).length) return Promise.resolve(true);
  if (picWaiting) return Promise.resolve(false);
  picWaiting = true;
  return new Promise(done => {
    const dlg = $('#pic-wait'), go = $('#pic-wait-go'), no = $('#pic-wait-cancel');
    let calm = 0, timer = 0;
    const end = ok => {
      clearInterval(timer); picWaiting = false;
      dlg.oncancel = go.onclick = no.onclick = null;
      go.hidden = false;
      if (dlg.open) dlg.close();
      done(ok);
    };
    const look = () => {
      const jobs = picJobs(ids);
      if (!jobs.length){
        if (++calm < 3) return;                       // one job can start right after another
        if (!click) return end(true);
        clearInterval(timer);
        $('#pic-wait-title').textContent = 'The pictures are finished';
        $('#pic-wait-text').textContent = 'Your slides are ready to print.'; go.title = '';
        go.textContent = 'Open the print window'; go.className = 'btn primary';
        return;
      }
      calm = 0;
      const n = jobs.reduce((k, w) => k + Math.max(0, w.left() || 0), 0);
      $('#pic-wait-title').textContent = n ? `${n} picture${n === 1 ? '' : 's'} left to finish` : 'Finishing the last pictures';
      $('#pic-wait-text').textContent = (n === 1 ? 'It is' : 'They are') + ' still loading or having the background removed. '
        + (poster ? 'The poster look goes on by itself as soon as ' + (n === 1 ? 'it is' : 'they are') + ' done.' : click ? 'Keep this open, and you can print as soon as ' + (n === 1 ? 'it is' : 'they are') + ' done.' : 'The export starts by itself as soon as ' + (n === 1 ? 'it is' : 'they are') + ' done.');
      go.textContent = 'Export now anyway'; go.className = 'btn ghost';
      go.title = 'Pictures that are not finished will be missing or keep their background';
    };
    go.onclick = () => end(true);
    no.onclick = () => end(false);
    dlg.oncancel = e => { e.preventDefault(); end(false); };
    go.hidden = poster;                                // it measures the pictures, so it needs them all
    look();
    timer = setInterval(look, 200);
    dlg.showModal();
  });
}
/* an export from the menu: only once this lecture's pictures are finished */
async function exportWhenReady(run, opts){
  if (!guardDeck()) return;
  if (await picturesReady([state.deck.id], opts)) await run();
}

async function ensureEmbedded(deck){
  const jobs = [];
  for (const s of deck.slides)
    for (const im of s.images)
      if (!im.draw && !im.src.startsWith('data:')) jobs.push(embedImage(im));
  if (deck.background && deck.background.src && !deck.background.src.startsWith('data:'))
    jobs.push(embedImage(deck.background));
  if (jobs.length) await Promise.allSettled(jobs);
}

/* the self-contained, navigable slide-deck HTML (reused by the single-deck
   export and the batch accessible export). Assumes images are already embedded
   and any math has been typeset. */
function standaloneHTML(deck){
  const katexLink = deckHasMath(deck)
    ? '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css">\n' : '';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<title>${escHTML(deck.title)}</title>
${katexLink}<style>
${slideCSS(deck.look)}
html,body{margin:0;height:100%;background:#000;overflow:hidden}
body>.slide{position:fixed;top:50%;left:50%;display:none;transform-origin:center}
body>.slide.on{display:block}
#hud{position:fixed;bottom:10px;left:0;right:0;display:flex;justify-content:space-between;
  padding:0 16px;font:12px ui-sans-serif,system-ui,sans-serif;color:#9fb0c2;z-index:99;
  opacity:0;transition:opacity .4s;pointer-events:none}
#hud.show{opacity:1}
</style></head><body>
${slidesHTML(deck)}
<div id="hud"><span id="ctr"></span><span>← → / click to navigate · made with LectureFlow</span></div>
<script>
var i=0,M=${deck.motion ? 'true' : 'false'},S=Array.prototype.slice.call(document.querySelectorAll('body>.slide'));
function fit(){var s=Math.min(innerWidth/1280,innerHeight/720);
  S.forEach(function(x){x.style.transform='translate(-50%,-50%) scale('+s+')'})}
function show(n){i=Math.max(0,Math.min(S.length-1,n));
  S.forEach(function(x,k){x.classList.toggle('on',k===i);if(M)x.classList.toggle('lf-motion',k===i)});
  document.getElementById('ctr').textContent=(i+1)+' / '+S.length}
addEventListener('resize',fit);
addEventListener('keydown',function(e){
  if(e.key==='ArrowRight'||e.key===' '||e.key==='PageDown')show(i+1);
  if(e.key==='ArrowLeft'||e.key==='PageUp')show(i-1);
  if(e.key==='Home')show(0); if(e.key==='End')show(S.length-1)});
addEventListener('click',function(){show(i+1)});
var H=document.getElementById('hud'),ht;
function hud(){H.classList.add('show');clearTimeout(ht);ht=setTimeout(function(){H.classList.remove('show')},1800)}
addEventListener('mousemove',hud);
fit();show(0);hud();
<\/script></body></html>`;
}

async function exportHTML(){
  if (!guardDeck()) return;
  toast('Building standalone HTML…');
  await ensureEmbedded(state.deck);
  const deck = state.deck;
  // pre-typeset any $...$ / $$...$$ math so the export captures static KaTeX
  // markup; the exported page just needs KaTeX's CSS (+ webfonts) to display it
  if (deckHasMath(deck)) await ensureKatex().catch(() => {});
  downloadText(safeName(deck.title) + '.html', standaloneHTML(forExport(deck)));
  toast('HTML deck downloaded');
}

/* ---------- accessible handout ----------
   A reflowed, single-column semantic document: real headings, images with
   descriptions shown as captions, points as lists, callouts and speaker notes
   in logical reading order. This is the format Canvas / Ally grade best —
   upload the .html as a page, or open it and Save-as-PDF for a clean handout. */
function buildHandoutHTML(deck){
  const esc = escHTML;
  const list = anns => anns.length
    ? '<ul>' + anns.map(a => `<li>${esc((a.full && a.full.trim()) || a.text || '')}</li>`).join('') + '</ul>' : '';
  // Speaker notes are intentionally omitted — they're teacher-private and often
  // hold answer keys, so they must not land in a student-facing handout.
  const figs = s => s.images.filter(im => !im.decorative && im.src).map(im => {
    const alt = imgAlt(s, im);
    const src = (im.cutout && im.cutSrc) ? im.cutSrc : im.src;
    return `<figure><img src="${esc(src)}" alt="${esc(alt)}">`
      + (alt ? `<figcaption>${esc(alt)}</figcaption>` : '') + `</figure>`;
  }).join('');

  let seenSection = false;
  const sections = [];
  for (const s of deck.slides){
    if (s.type === 'title'){                          // becomes the document h1
      const outs = titleOutcomes(s);
      if (outs.length) sections.push(`<section><h2>Course outcomes</h2><ul>${outs.map(o => `<li>${esc(o)}</li>`).join('')}</ul></section>`);
      continue;
    }
    let body = '';
    if (s.type === 'section'){
      seenSection = true;
      body += `<h2>${esc(s.headline || 'Section')}</h2>`;
      if (s.callout) body += `<p class="callout">${esc(s.callout)}</p>`;
      body += figs(s);
    } else if (s.type === 'roadmap'){
      body += `<h2>${esc(s.headline || 'Overview')}</h2>` + list(s.annotations || []);
    } else if (s.type === 'takeaway'){
      body += `<h2>${esc(s.headline || 'Key takeaways')}</h2>` + list(s.annotations || []);
      if (s.callout) body += `<p class="callout">${esc(s.callout)}</p>`;
      body += figs(s);
    } else {                                          // content
      const h = seenSection ? 'h3' : 'h2';
      body += `<${h}>${esc(s.headline || 'Slide')}</${h}>`;
      body += figs(s);
      body += list(s.annotations || []);
      if (s.callout) body += `<p class="callout"><strong>Key point:</strong> ${esc(s.callout)}</p>`;
    }
    if (body.trim()) sections.push(`<section>${body}</section>`);
  }
  const title = deck.title || 'Lecture';
  const meta = [deck.presenter, deck.date].filter(Boolean).map(esc).join(' · ');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{color-scheme:light}
body{max-width:820px;margin:0 auto;padding:40px 24px;font:16px/1.6 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#1a1a1a;background:#fff}
h1{font-size:30px;line-height:1.2;margin:0 0 4px}
.lead{color:#555;margin:0 0 26px}
h2{font-size:23px;margin:32px 0 10px;padding-top:14px;border-top:2px solid #e6e6e6}
h3{font-size:19px;margin:24px 0 8px}
h4{font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:#666;margin:14px 0 4px}
figure{margin:14px 0}
figure img{max-width:100%;height:auto;border-radius:8px;border:1px solid #ddd}
figcaption{font-size:14px;color:#555;margin-top:6px;font-style:italic}
ul{margin:8px 0;padding-left:22px} li{margin:4px 0}
.callout{background:#f3f6fa;border-left:4px solid #2f7fd6;padding:10px 14px;border-radius:0 8px 8px 0;margin:12px 0}
.notes{background:#fafafa;border:1px solid #eee;border-radius:8px;padding:8px 14px;margin:12px 0;font-size:14.5px;color:#333}
@media print{body{max-width:none;padding:0} figure,section{break-inside:avoid}}
</style></head>
<body>
<h1>${esc(title)}</h1>
${meta ? `<p class="lead">${meta}</p>` : ''}
${sections.join('\n')}
</body></html>`;
}

/* Give every image on `deck` that needs one a real description by looking at
   it (vision, Haiku): junk/empty alts, images changed since last described, and
   — with describeAll — every non-hand-written image. Mutates the deck in place
   and returns { filled, viaAI }. `onProgress(done, total)` is called per image. */
async function fillDeckAlts(deck, { describeAll = false, onProgress } = {}){
  const needy = [];
  deck.slides.forEach(s => s.images.forEach(im => { if (altNeedsWork(s, im, describeAll)) needy.push({ s, im }); }));
  const hasKey = !!settings.anthropicKey;
  let filled = 0, viaAI = 0;
  for (let i = 0; i < needy.length; i++){
    const { s, im } = needy[i];
    if (onProgress) onProgress(i + 1, needy.length);
    const data = (im.cutout && im.cutSrc) ? im.cutSrc : im.src;
    let desc = '';
    if (hasKey && data.startsWith('data:')){
      try {
        const ctx = [s.figure && ('Figure: ' + s.figure), s.headline && ('Slide: ' + s.headline)].filter(Boolean).join(' · ');
        desc = await anthropicVisionAlt(data, ctx);
        if (desc){ im.descAI = true; im.altFor = imgFingerprint(im); viaAI++; }
      } catch (e){ desc = ''; }
    }
    if (!desc)   // no key or the call failed: generic-but-safe fallback
      desc = (s.images.length === 1 && s.figure && s.figure.trim()) ? s.figure.trim() : (s.headline || '').trim();
    if (desc){ im.desc = desc; filled++; }
  }
  return { filled, viaAI, needed: needy.length };
}

async function exportHandout(){
  if (!guardDeck()) return;
  toast('Preparing accessible export…');
  await ensureEmbedded(state.deck);
  const deck = state.deck;

  // always re-describe every image fresh (Haiku is cheap) so stale provider
  // titles never linger; only hand-written descriptions are preserved
  const before = deck.slides.some(s => s.images.some(im => altNeedsWork(s, im, true)));
  if (before) checkpoint();
  const { filled, viaAI } = await fillDeckAlts(deck, { describeAll: true,
    onProgress: (n, total) => toast(`Describing images for accessibility… ${n}/${total}`, 60000) });
  if (filled){
    save(); refreshRailThumb(state.cur);
    toast(`Filled ${filled} image description${filled === 1 ? '' : 's'}${viaAI ? ` (${viaAI} by looking at the image)` : ''} · building handout…`, 6000);
  }

  const ex = forExport(deck);
  downloadText(safeName(deck.title) + '-handout.html', buildHandoutHTML(ex));
  // the slides as a real PDF too (one slide per page, bookmarked, searchable)
  try {
    const pdf = await buildSlidesPDF(ex, { onProgress: (k, n) => toast(`Building the slides PDF… ${k} of ${n}`, 60000) });
    downloadBlob(safeName(deck.title) + ' - slides.pdf', pdf);
    toast('Downloaded the accessible handout (.html) and the slides PDF: upload both to Canvas, and open the PDF on your tablet to lecture from', 10000);
  } catch (e){
    toast('Accessible handout downloaded, but the slides PDF could not be built (' + (e.message || 'error') + ')', 10000);
  }
}

/* Batch: for each selected deck, re-describe every image (vision), then bundle
   the slide deck AND its accessible handout into one ZIP with consistent names.
   Descriptions are persisted back to each deck so the work isn't lost. */
async function batchAccessibleExport(ids){
  if (!ids || !ids.length) return;
  try { await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js'); }
  catch (e){ toast('Could not load the ZIP library — check your network'); return; }
  const zip = new window.JSZip();
  const used = new Set();
  let done = 0, ok = 0, totalImgs = 0, pdfFailed = 0;
  for (const id of ids){
    done++;
    let deck;
    try { deck = await loadDeck(id); } catch (e){ deck = null; }
    if (!deck || !deck.slides || !deck.slides.length) continue;
    const title = deck.title || 'Untitled';
    toast(`Deck ${done}/${ids.length}: “${title}” — embedding images…`, 60000);
    await ensureEmbedded(deck);
    if (deckHasMath(deck)) await ensureKatex().catch(() => {});
    // re-describe every image by looking at it
    const { filled, viaAI } = await fillDeckAlts(deck, { describeAll: true,
      onProgress: (n, total) => toast(`Deck ${done}/${ids.length}: “${title}” — describing images ${n}/${total}…`, 60000) });
    totalImgs += viaAI;
    // persist the new descriptions back to the stored deck
    if (filled){ try { await putDeck(deck); } catch (e){} }
    // consistent, unique, title-based names inside a per-deck folder
    let base = safeName(title); let name = base, n = 2;
    while (used.has(name.toLowerCase())) name = base + '-' + (n++);
    used.add(name.toLowerCase());
    // flat (no per-deck sub-folders) so files drop straight into a Canvas module;
    // each filename is already prefixed with the unique deck name
    const ex = forExport(deck);
    zip.file(name + '.html', standaloneHTML(ex));
    zip.file(name + ' - accessible handout.html', buildHandoutHTML(ex));
    zip.file(name + ' - clean slides (no labels).html', standaloneHTML(cleanDeck(ex)));
    try {
      zip.file(name + ' - slides.pdf', await buildSlidesPDF(ex, {
        onProgress: (k, total) => toast(`Deck ${done}/${ids.length}: “${title}” — slides PDF ${k}/${total}…`, 60000) }));
    } catch (e){ pdfFailed++; }
    ok++;
  }
  if (!ok){ toast('Nothing to export'); return; }
  toast('Zipping…', 30000);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  downloadBlob('LectureFlow-accessible-export.zip', blob);
  toast(`Exported ${ok} deck${ok === 1 ? '' : 's'} — slides, slides PDF, clean slides & accessible handout each${totalImgs ? `, ${totalImgs} images described` : ''}${pdfFailed ? ` (${pdfFailed} PDF${pdfFailed === 1 ? '' : 's'} could not be built)` : ''} — unzip and upload to Canvas`, 10000);
  // reflect any updated home-screen metadata (unchanged here, but harmless)
  renderHome();
}

/* ================= slides PDF (real file, for tablets and Canvas) =================
   One 16:9 page per slide, rendered by the browser itself (so cut-outs, ovals,
   blurred backgrounds and shadows look exactly as on screen), with:
   - an invisible text layer per page (headline, roots, labels, bottom line,
     image descriptions) so the PDF is searchable and readable aloud,
   - bookmarks for every slide, grouped under their section, for quick jumping,
   - document title / author / language metadata, and an image-credits page.
   Speaker notes are left out (they can hold quiz answer keys). */
const JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
const HTML2CANVAS_URL = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
const PDF_SCALE = 1.5;                 // 1920×1080 per slide: sharp on a tablet, ~200-400 KB a page

/* render a slide node to a JPEG data URL via an SVG <foreignObject> (pixel-identical to the screen) */
function rasterViaSVG(node, scale){
  return new Promise((resolve, reject) => {
    const W = SLIDE_W, H = SLIDE_H;
    const xhtml = new XMLSerializer().serializeToString(node);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * scale}" height="${H * scale}" viewBox="0 0 ${W} ${H}">`
      + `<foreignObject x="0" y="0" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${W}px;height:${H}px;margin:0">`
      + `<style><![CDATA[${slideCSS(node.classList && node.classList.contains('poster') || node.querySelector('.poster'))}]]></style>${xhtml}</div></foreignObject></svg>`;
    const img = new Image();
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = W * scale; cv.height = H * scale;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL('image/jpeg', 0.86));   // throws on browsers that taint foreignObject (Safari)
      } catch (e){ reject(e); }
    };
    img.onerror = () => reject(new Error('svg render failed'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}
/* fallback renderer for browsers that block the SVG route */
async function rasterViaHtml2canvas(node, scale){
  await loadScript(HTML2CANVAS_URL);
  const host = el('div', '', 'position:fixed;left:-20000px;top:0;width:1280px;height:720px;');
  host.appendChild(node);
  document.body.appendChild(host);
  try {
    const cv = await window.html2canvas(node, { scale, backgroundColor: '#ffffff', useCORS: true, logging: false, width: SLIDE_W, height: SLIDE_H });
    return cv.toDataURL('image/jpeg', 0.86);
  } finally { host.remove(); }
}
async function slideJPEG(slide, deck, i, total){
  const node = renderSlide(slide, deck, { index: i, total });
  try { return await rasterViaSVG(node, PDF_SCALE); }
  catch (e){ return await rasterViaHtml2canvas(renderSlide(slide, deck, { index: i, total }), PDF_SCALE); }
}
/* the words on a slide, in reading order, for the PDF's hidden text layer */
function slidePlainText(s, deck){
  const parts = [];
  if (s.type === 'title') parts.push(s.headline || deck.title, s.callout, deck.presenter, deck.date);
  else parts.push(s.headline);
  if (s.say) parts.push(`(${s.say})`);
  const roots = effRoots(s, deck);
  if (roots) parts.push(roots);
  if (s.type === 'title' && titleOutcomes(s).length) parts.push('Course outcomes:');
  for (const a of s.annotations || []) parts.push(a.full && a.full.trim() ? a.full : a.text);
  if (s.type !== 'title') parts.push(s.callout);
  for (const t of s.texts || []) parts.push(t.text);
  for (const im of s.images || []){
    if (im.draw && deck.fillView === 'projector'){ parts.push('Space for a drawing'); continue; }
    const alt = imgAlt(s, im);
    if (alt && !im.decorative) parts.push((im.draw ? 'Drawing: ' : 'Image: ') + alt);
  }
  return parts.filter(x => x && String(x).trim()).map(x => fillPlain(mathToPlainText(String(x)), deck.fillView).trim()).join('\n');
}
/* the PDF's built-in fonts only cover Latin-1: keep accents' base letters, drop the rest */
function pdfSafe(t){
  return String(t || '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
    .replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, '');
}
function pdfBookmarkLabel(s, i){
  const head = (s.headline || '').trim() || (s.type === 'title' ? 'Title' : 'Slide');
  return pdfSafe(`${i + 1}. ${s.recap ? 'Roadmap (where we are)' : head}`).slice(0, 120);
}
async function buildSlidesPDF(deck, { onProgress } = {}){
  await loadScript(JSPDF_URL);
  const { jsPDF } = window.jspdf;
  const PW = 960, PH = 540;           // points; 16:9
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: [PW, PH], compress: true });
  doc.setProperties({ title: pdfSafe(deck.title || 'Lecture'), subject: 'Lecture slides',
    author: pdfSafe(deck.presenter || ''), keywords: pdfSafe(deck.date || ''), creator: 'LectureFlow' });
  try { doc.setLanguage('en-US'); } catch (e){}
  try { doc.setDisplayMode('fullwidth', 'continuous', 'UseOutlines'); } catch (e){}
  const n = deck.slides.length;
  let section = null;
  for (let i = 0; i < n; i++){
    const s = deck.slides[i];
    onProgress && onProgress(i + 1, n);
    if (i) doc.addPage([PW, PH], 'landscape');
    doc.addImage(await slideJPEG(s, deck, i, n), 'JPEG', 0, 0, PW, PH, undefined, 'FAST');
    // hidden text: searchable, selectable, and readable by screen readers
    const txt = pdfSafe(slidePlainText(s, deck));
    if (txt){
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(12);
      doc.text(doc.splitTextToSize(txt, PW - 80), 40, 60, { renderingMode: 'invisible' });
    }
    // bookmarks: each topic at the top level (starting at its "where we are"
    // roadmap when one comes right before it), with its slides inside
    try {
      const next = deck.slides[i + 1];
      const prev = deck.slides[i - 1];
      if (s.type === 'title') section = doc.outline.add(null, pdfBookmarkLabel(s, i), { pageNumber: i + 1 });
      else if (s.recap && next && next.type === 'section'){
        section = doc.outline.add(null, pdfSafe(`${i + 1}. ${next.headline || 'Section'}`).slice(0, 120), { pageNumber: i + 1 });
        doc.outline.add(section, pdfBookmarkLabel(s, i), { pageNumber: i + 1 });
      }
      else if (s.type === 'section' && !(prev && prev.recap)) section = doc.outline.add(null, pdfBookmarkLabel(s, i), { pageNumber: i + 1 });
      else doc.outline.add(section, pdfBookmarkLabel(s, i), { pageNumber: i + 1 });
    } catch (e){}
  }
  // image credits
  const attrs = collectAttributions(deck);
  if (attrs.length){
    doc.addPage([PW, PH], 'landscape');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.setTextColor(20, 30, 40);
    doc.text('Image credits', 48, 64);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(60, 70, 80);
    const lines = attrs.map(a => pdfSafe(`Slide ${a.slide}: ${a.author} · ${a.sourceName} · ${a.license}${a.pageUrl ? ' · ' + a.pageUrl : ''}`));
    let y = 96;
    for (const l of lines){
      for (const part of doc.splitTextToSize(l, PW - 96)){
        if (y > PH - 36){ doc.addPage([PW, PH], 'landscape'); y = 56; }
        doc.text(part, 48, y); y += 14;
      }
    }
    try { doc.outline.add(null, 'Image credits', { pageNumber: doc.getNumberOfPages() }); } catch (e){}
  }
  return doc.output('blob');
}
async function exportSlidesPDF(){
  if (!guardDeck()) return;
  toast('Building the PDF…', 60000);
  try {
    await ensureEmbedded(state.deck);
    const blob = await buildSlidesPDF(forExport(state.deck), { onProgress: (k, n) => toast(`Building the PDF… slide ${k} of ${n}`, 60000) });
    downloadBlob(safeName(state.deck.title) + ' - slides.pdf', blob);
    toast('PDF downloaded: one slide per page, with bookmarks for each section', 7000);
  } catch (e){
    toast('Could not build the PDF (' + (e.message || 'error') + '). Try Export → PDF (print) instead', 9000);
  }
}

async function exportPDF(){
  if (!guardDeck()) return;
  await ensureEmbedded(state.deck);
  const deck = state.deck;
  const hasMath = deckHasMath(deck);
  if (hasMath) await ensureKatex().catch(() => {});
  const katexLink = hasMath
    ? '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css">\n' : '';
  const w = window.open('', '_blank');
  if (!w){ toast('Pop-up blocked — allow pop-ups to export PDF'); return; }
  w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8">
<title>${escHTML(deck.title)}</title>
${katexLink}<style>${slideCSS(deck.look)}
@page{size:1280px 720px;margin:0}
html,body{margin:0;padding:0}
.slide{page-break-after:always;break-after:page}
</style></head><body>${slidesHTML(forExport(deck))}</body></html>`);
  w.document.close();
  // print once every picture in that window has appeared
  const imgs = [...w.document.images];
  const shown = () => imgs.filter(i => i.complete).length;
  for (let t = 0; !w.closed && shown() < imgs.length && t < 100; t++){
    if (t % 5 === 4) toast(`Getting the pictures ready to print… ${imgs.length - shown()} left`, 3000);
    await sleepMs(200);
  }
  await Promise.race([Promise.allSettled(imgs.map(i => i.decode ? i.decode() : null)), sleepMs(8000)]);
  await sleepMs(600);
  if (w.closed) return;
  try { w.focus(); w.print(); } catch (e) {}
  toast('Use the print dialog → “Save as PDF”');
}

/* PowerPoint text runs for a line with [[blanks]]: underlined space on the
   projector, gold on the presenter, plain otherwise */
function fillRuns(t, fv, dark){
  const runs = [];
  let last = 0;
  for (const m of t.matchAll(FILL_RE)){
    if (m.index > last) runs.push({ text: t.slice(last, m.index) });
    if (fv === 'projector')
      runs.push({ text: '\u00a0'.repeat(Math.max(4, Math.round(m[1].length * 1.4))), options: { underline: { style: 'sng', color: dark ? '8899AA' : '9AA7B2' } } });
    else if (fv === 'presenter') runs.push({ text: m[1], options: { color: dark ? 'F2C14E' : '8A5D00' } });
    else runs.push({ text: m[1] });
    last = m.index + m[0].length;
  }
  if (last < t.length) runs.push({ text: t.slice(last) });
  return runs;
}
/* a drawing as a PNG PowerPoint can show everywhere (SVG support varies) */
function rasterizeToPng(src, w, h){
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const k = 2, cv = document.createElement('canvas');
        cv.width = Math.round(w * k); cv.height = Math.round(h * k);
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height);
        const r = Math.min(cv.width / (img.naturalWidth || w), cv.height / (img.naturalHeight || h));
        const dw = (img.naturalWidth || w) * r, dh = (img.naturalHeight || h) * r;
        ctx.drawImage(img, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
        resolve(cv.toDataURL('image/png'));
      } catch (e){ resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/* does this slide set its own click order (lecture bundle click=N)? */
function slideHasClicks(s){
  return !!(s.calloutClick || (s.annotations || []).some(a => a.click) || (s.images || []).some(i => i.click) || (s.texts || []).some(t => t.click)
    || (s.rings || []).some(r => r.click) || (s.marks || []).some(m => m.click) || (s.arrows || []).some(a => a.click));
}
/* PowerPoint click animations: every shape named lfclick<N>n<k> appears ("Appear", no motion)
   on click N; shapes sharing a number appear together. Written into each slide's <p:timing>. */
async function addClickAnimations(buf){
  const JSZip = await ensureJSZip();
  const zip = await JSZip.loadAsync(buf);
  const files = Object.keys(zip.files).filter(f => /^ppt\/slides\/slide\d+\.xml$/.test(f));
  for (const f of files){
    let xml = await zip.file(f).async('string');
    if (!/name="lfclick\d+n\d+"/.test(xml) || /<p:timing>/.test(xml)) continue;
    const groups = new Map();
    const re = /<p:cNvPr\b[^>]*?\bid="(\d+)"[^>]*?\bname="lfclick(\d+)n\d+"|<p:cNvPr\b[^>]*?\bname="lfclick(\d+)n\d+"[^>]*?\bid="(\d+)"/g;
    let m;
    while ((m = re.exec(xml))){
      const id = m[1] || m[4], k = +(m[2] || m[3]);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(id);
    }
    if (!groups.size) continue;
    let ctn = 2;
    const next = () => ++ctn;
    let seq = '';
    for (const k of [...groups.keys()].sort((a, b) => a - b)){
      const outer = next(), inner = next();
      let effects = '';
      groups.get(k).forEach((spid, j) => {
        const eff = next(), set = next();
        effects += `<p:par><p:cTn id="${eff}" presetID="1" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="${j ? 'withEffect' : 'clickEffect'}">`
          + `<p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr>`
          + `<p:cTn id="${set}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>`
          + `<p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst>`
          + `</p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set></p:childTnLst></p:cTn></p:par>`;
      });
      seq += `<p:par><p:cTn id="${outer}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>`
        + `<p:par><p:cTn id="${inner}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>${effects}</p:childTnLst></p:cTn></p:par>`
        + `</p:childTnLst></p:cTn></p:par>`;
    }
    // build list: shapes only (pictures take no entry, as PowerPoint itself writes it)
    const picIds = new Set([...xml.matchAll(/<p:nvPicPr>\s*<p:cNvPr\b[^>]*?\bid="(\d+)"/g)].map(x => x[1]));
    const bld = [...groups.values()].flat().filter(id => !picIds.has(id)).map(id => `<p:bldP spid="${id}" grpId="0" animBg="1"/>`).join('');
    const timing = `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>`
      + `<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${seq}</p:childTnLst></p:cTn>`
      + `<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>`
      + `<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>`
      + `</p:childTnLst></p:cTn></p:par></p:tnLst>${bld ? `<p:bldLst>${bld}</p:bldLst>` : ''}</p:timing>`;
    xml = /<p:extLst>(?![\s\S]*<\/p:cSld>)/.test(xml) ? xml.replace(/<p:extLst>(?![\s\S]*<\/p:cSld>)/, timing + '<p:extLst>') : xml.replace('</p:sld>', timing + '</p:sld>');
    zip.file(f, xml);
  }
  return await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}
async function exportPPTX(opts = {}){
  if (!guardDeck()) return;
  toast('Preparing PowerPoint…', 15000);
  try { await loadScript('https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js'); }
  catch (e) { toast('Could not load the PPTX library — check your network'); return; }
  await ensureEmbedded(state.deck);

  const deck = opts.deck || forExport(state.deck), pal = palette(deck);
  const fv = deck.fillView || 'full';
  const projAll = !!fillThemeOf(deck, fv);
  const TS = deck.textScale || 1;
  const p = new window.PptxGenJS();
  p.defineLayout({ name: 'LF', width: 13.333, height: 7.5 });
  p.layout = 'LF';
  const I = px => +(px / 96).toFixed(3);                  // 1280px / 13.333in = 96 px/in
  const C = c => (c || '#000000').replace('#', '');
  // a fill from "#rrggbb" or "rgba(r,g,b,a)" → pptxgenjs { color, transparency }
  const fillOf = c => {
    const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/.exec(c || '');
    if (!m) return { color: C(c) };
    const hex = [m[1], m[2], m[3]].map(v => (+v).toString(16).padStart(2, '0')).join('').toUpperCase();
    return m[4] != null && +m[4] < 1 ? { color: hex, transparency: Math.round((1 - +m[4]) * 100) } : { color: hex };
  };
  const poster = !!deck.look, SERIF = poster ? 'Arial' : 'Georgia', SANS = 'Arial';
  if (poster) await posterFontReady();

  const bg = poster ? null : deck.background;
  const bgData = (!projAll && bg && bg.src && bg.src.startsWith('data:'))
    ? await blurImageDataURL(bg.src, bg.blur || 0) : null;
  // sharp (unblurred) variant for the first slide, when that option is set
  const bgDataSharp = (!projAll && (deck.bgSharpFirst || deck.bgFirstOnly) && bg && bg.src && bg.src.startsWith('data:')) ? bg.src : null;
  // drawings go in as PNGs
  const drawPng = new Map();
  if (fv !== 'projector')
    for (const sd of deck.slides) for (const im of sd.images)
      if (im.draw && im.src) drawPng.set(im.id, await rasterizeToPng(im.src, im.w, im.h));
  // no colour wash — let the photo show; text colour follows the photo brightness
  // with a contrasting drop shadow for legibility
  const bgTextLight = !!(bgData && bg.dark);
  const txtShadowBg = bgData
    ? { type: 'outer', color: bgTextLight ? '000000' : 'FFFFFF', blur: 4, offset: 2, angle: 90, opacity: 0.6 }
    : undefined;
  await measureDeckPictures(deck);
  const tonedBg = {};
  if (bgData && photoToned(deck)) for (const [i, sd] of [...deck.slides.entries(), [-1, null]]){
    const dk = sd ? isDark(sd) : true, sharp = !!bgDataSharp && i === 0, k = (dk ? 'd' : 'l') + (sharp ? 's' : '');
    if (!tonedBg[k] && !(deck.bgFirstOnly && i !== 0))
      tonedBg[k] = await tonedPhotoURL(sharp ? bgDataSharp : bgData, veilColor(pal, dk), photoFade(deck, pal, dk, sharp));
  }
  const addBackground = (sl, idx, dk = true) => {
    const sharp = !!bgDataSharp && idx === 0;
    const data = tonedBg[(dk ? 'd' : 'l') + (sharp ? 's' : '')] || (sharp ? bgDataSharp : bgData);
    if (!data) return;
    sl.addImage({ data, x: 0, y: 0, w: 13.333, h: 7.5, sizing: { type: 'cover', w: 13.333, h: 7.5 } });
  };
  const addFrame = (sl, dark, onBg = !!bgData, e = null) => {
    if (!deck.frame || poster) return;
    if (e){
      // beside an edge photo: three sides, round the text only
      const o = { color: ((onBg && !photoToned(deck)) || dark) ? 'FFFFFF' : '141C2C', width: 1.5, transparency: onBg ? 30 : (dark ? 55 : 80) };
      const L = e.left || 16, T0 = e.top || 16;
      const seg = (x, y, w, h) => sl.addShape('line', { x: I(x), y: I(y), w: I(w), h: I(h), line: o });
      if (e.shaped){
        // stop where the photo's edge crosses the frame
        const m = e.shaped, at = y => m.x + m.w * (1 - (1 - SLANT_K) * (y - m.y) / m.h), R = m.h * CIRCLE_K, dy = y => y - m.y - m.h / 2;
        const cut = y => m.x + R - Math.sqrt(Math.max(0, R * R - dy(y) ** 2));
        for (const y of [16, 704]) m.shape === 'slant' ? seg(at(y), y, 1264 - at(y), 0) : seg(16, y, Math.min(1264, cut(y)) - 16, 0);
        seg(m.shape === 'slant' ? 1264 : 16, 16, 0, 688);
        return;
      }
      if (e.band){
        const a = e.band.y, b = a + e.band.h;
        for (const y of [16, 704]) seg(16, y, 1248, 0);
        for (const x of [16, 1264]){ seg(x, 16, 0, a - 16); seg(x, b, 0, 704 - b); }
        return;
      }
      if (e.left) seg(L, 16, 1264 - L, 0); else seg(16, T0, 0, 704 - T0);
      seg(1264, T0, 0, 704 - T0); seg(L, 704, 1264 - L, 0);
      return;
    }
    sl.addShape('rect', { x: I(16), y: I(16), w: I(1280 - 32), h: I(720 - 32),
      fill: { type: 'none' },
      line: { color: ((onBg && !photoToned(deck)) || dark) ? 'FFFFFF' : '141C2C', width: 1.5,
              transparency: onBg ? 30 : (dark ? 55 : 80) } });
  };
  const arrowC = arrowColor(deck);

  const addLine = (sl, x1, y1, x2, y2, opt = {}) => {
    const dx = x2 - x1, dy = y2 - y1;
    sl.addShape('line', {
      x: I(Math.min(x1, x2)), y: I(Math.min(y1, y2)),
      w: Math.max(I(Math.abs(dx)), 0.01), h: Math.max(I(Math.abs(dy)), 0.01),
      flipH: (dx < 0) !== (dy < 0),
      line: { color: C(opt.color || pal.accent), width: opt.width || 1.5,
              endArrowType: opt.arrow ? 'triangle' : 'none' },
    });
  };

  let clickSeq = 0, usedClicks = false;
  for (const [idx, s] of deck.slides.entries()) {
    const fth = fillThemeOf(deck, fv);
    const dark = poster ? false : fth ? fth.dark : isDark(s);
    const projLight = !!(fth && !dark);   // projector look: white boxes, nothing dark to write over
    // cinematic reveal: for content slides create one PPTX slide per reveal step
    // (not in fill-in decks: every version must keep the same slide numbers)
    const isContentBranch = s.type !== 'title' && s.type !== 'roadmap' && s.type !== 'section' && s.type !== 'takeaway';
    const ownClicks = slideHasClicks(s);
    const revealAnns = deck.motion && !deck.fillIn && !ownClicks && isContentBranch && s.annotations && s.annotations.length > 0;
    const revSteps = revealAnns ? s.annotations.length + 1 : 1;
    for (let revStep = 0; revStep < revSteps; revStep++) {
    const maxAnns = revealAnns ? revStep : Infinity;
    const sl = p.addSlide();
    // click order (click=1, 2, 3…): shapes drawn while curClick is set are named for the
    // "Appear on click" animations added once the file is written
    let curClick = null;
    for (const m of ['addText', 'addShape', 'addImage']){
      const orig = sl[m].bind(sl);
      sl[m] = (...args) => {
        const o = m === 'addImage' ? args[0] : args[1];
        if (curClick && o && typeof o === 'object'){ o.objectName = `lfclick${curClick}n${++clickSeq}`; usedClicks = true; }
        return orig(...args);
      };
    }
    const bgHere = !!bgData && !(deck.bgFirstOnly && idx !== 0);
    sl.background = { color: fth && !dark ? 'FFFFFF' : C(dark ? pal.darkSolid : (deck.bgFirstOnly && !bgHere ? WARM_WHITE : pal.lightSolid)) };
    if (bgHere) addBackground(sl, idx, dark);
    if (poster){
      sl.background = { color: C(POSTER_PAPER) };
      for (const q of (s.look && s.look.panels) || []) sl.addShape('rect', { x: I(q.x), y: I(q.y), w: I(q.w), h: I(q.h), fill: { color: C(q.paper ? POSTER_PAPER : pal.accent) }, line: { type: 'none' } });
    }
    const txtShadow = bgHere && !photoToned(deck) ? txtShadowBg : undefined;
    let ink = poster ? C(POSTER_INK) : dark ? 'EDF3F9' : '17252F';
    if (bgHere) ink = (photoToned(deck) ? dark : bgTextLight) ? 'F4F8FB' : '16222C';
    const acc = C(dark ? pal.accent : pal.accentInk);
    const accBar = C(pal.accent);

    const rule = (x, y, w) => poster ? null : sl.addShape('rect', { x: I(x), y: I(y), w: I(w), h: I(5), fill: { color: accBar } });
    // PPTX text boxes can't typeset $...$ / $$...$$ TeX, so flatten it to readable plain text
    const T = (text, o) => {
      const t = mathToPlainText(text);
      const base = { fontFace: SANS, color: ink, shadow: txtShadow, ...o };
      // the bottom line can carry its own click (CALLOUT … {click=N})
      const prev = curClick;
      if (s.calloutClick && text === s.callout) curClick = s.calloutClick;
      try { return sl.addText(hasFill(t) ? fillRuns(t, fv, dark) : t, base); }
      finally { curClick = prev; }
    };
    const boxAlign = key => (s.boxes && s.boxes[key] && s.boxes[key].align) || undefined;
    const boxObj = key => (s.boxes && s.boxes[key]) || {};
    // custom text colour / background fill carried over from the editor
    const textColor = obj => (obj && obj.color) ? { color: C(obj.color) } : {};
    const colorOpts = obj => Object.assign({}, textColor(obj),
      (obj && obj.bg) ? { fill: fillOf(obj.bg) } : {});
    const bgFill = (obj, fallback) => (obj && obj.bg) ? fillOf(obj.bg) : { color: fallback };
    const pt = px => Math.max(8, Math.round(px * 0.62));   // slide px → PPT points
    const lateDraws = [];   // text that must sit above the pictures (a question over a carried-forward diagram)

    // poster slides: each text at its own place, sized so it breaks into the lines it has on screen
    const planned = poster && s.look && s.look.kind !== 'plain';
    const pBox = (key, text, wt, o = {}) => {
      const b = boxObj(key);
      if (!text || b.hidden || b.x == null) return;
      const ls = key === 'headline' ? PH_LS : 0, fs = b.fs || 28, n = posterLines(text, fs, b.w, wt, ls);
      T(text, { x: I(b.x), y: I(b.y), w: I(b.w), h: I(n * fs * 1.2 + 8), fontSize: posterPt(text, fs, b.w, wt, ls), bold: wt >= 600, margin: 0, valign: 'top',
        lineSpacingMultiple: key === 'headline' ? 0.86 : 0.98, align: boxAlign(key), ...colorOpts(b), ...o });
    };
    if (planned && s.type === 'title'){
      pBox('headline', s.headline || deck.title, 800); pBox('callout', s.callout, 600);
      pBox('presenter', deck.presenter, 700); if (deck.date) pBox('kicker', deck.date, 500);
      const outs = titleOutcomes(s), ob = boxObj('outcomes');
      if (outs.length && ob.x != null) T(outs.join('\n'), { x: I(ob.x), y: I(ob.y), w: I(ob.w), h: I(outs.length * ob.fs * 2), fontSize: ob.fs * 0.7, margin: 0, valign: 'top' });
    }
    else if (planned){ pBox('headline', s.headline, 800); pBox('callout', s.callout, 700); }
    else if (s.type === 'title'){
      const G = titleGeom(s), up = G.up;
      T((deck.date || 'Lecture').toUpperCase(), { x: I(96), y: I(212 - up), w: I(1000), h: I(36), fontSize: 12 * TS, charSpacing: 4, color: C(dark ? pal.accent2 : (pal.accentInk || pal.accent)), align: boxAlign('kicker') });
      rule(96, 268 - up, 64);
      T(s.headline || deck.title, { x: I(96), y: I(292 - up), w: I(1010), h: I(s.callout ? 96 : 210), fontFace: SERIF, fontSize: pt(fitHeadlineFS(s.headline || deck.title, 1000, 74, 44) * TS), bold: true, align: boxAlign('headline'), ...colorOpts(boxObj('headline')) });
      if (s.callout) T(s.callout, { x: I(96), y: I(392 - up), w: I(1010), h: I(60), fontFace: SERIF, fontSize: pt(32 * TS), align: boxAlign('callout'), ...colorOpts(boxObj('callout')) });
      if (G.outs.length){
        sl.addText([{ text: 'COURSE OUTCOMES', options: { fontSize: 9, bold: true, charSpacing: 3, color: C(dark ? pal.accent2 : pal.accentInk), breakLine: true } },
          ...G.outs.map((o, k) => ({ text: mathToPlainText(o), options: { fontSize: pt(G.fs), color: ink, breakLine: k < G.outs.length - 1 } }))],
          { x: I(96), y: I(G.outY), w: I(1010), h: I(24 + G.outs.length * G.lh), fontFace: SANS, valign: 'top', lineSpacingMultiple: 1.1, margin: 0 });
      }
      if (deck.presenter) T(deck.presenter, { x: I(96), y: I(G.outs.length ? G.presY + 10 : 516), w: I(900), h: I(40), fontSize: 16 * TS, color: dark ? '9FB2C4' : '5B6B7C', align: boxAlign('presenter') });
    }
    else if (s.type === 'roadmap'){
      T(s.headline || 'Roadmap', { x: I(96), y: I(60), w: I(1000), h: I(70), fontFace: SERIF, fontSize: pt(fitHeadlineFS(s.headline || 'Roadmap', 1000, 46, 30)), bold: true });
      const g = roadmapGeom(s.annotations.length, true);
      const hi = s.recapHighlight;
      s.annotations.forEach((a, i) => { curClick = a.click || null;
        const st = g.stops[i], r = g.horizontal ? 38 : 27;
        const here = hi != null && i === hi;
        sl.addText(String(i + 1), { shape: 'ellipse', x: I(st.cx - r), y: I(st.cy - r), w: I(r * 2), h: I(r * 2),
          align: 'center', fontFace: SERIF, fontSize: g.horizontal ? 20 : 15,
          color: here ? '0B1220' : C(dark ? pal.accent2 : (pal.accentInk || pal.accent)), bold: true,
          line: { color: accBar, width: 2 },
          fill: { color: here ? C(pal.accent) : C(dark ? pal.darkSolid : pal.lightSolid) } });
        if (here)
          T('NOW', g.horizontal
            ? { x: I(st.cx - 100), y: I(st.cy - r - 30), w: I(200), h: I(22), align: 'center', fontSize: 9, bold: true, charSpacing: 3, color: C(pal.accent2) }
            : { x: I(st.cx + 56), y: I(st.cy - r - 24), w: I(300), h: I(22), fontSize: 9, bold: true, charSpacing: 3, color: C(pal.accent2) });
        const lblOpts = (hi != null && i < hi) ? { transparency: dark ? 32 : 50 } : {};
        if (g.horizontal)
          T(a.text, { x: I(st.cx - 100), y: I(st.cy + 56), w: I(200), h: I(110), align: 'center', fontSize: 12.5, bold: true, ...lblOpts });
        else
          T(annDisplayText(a), { x: I(st.cx + 50), y: I(st.cy - 20), w: I(g.twoCol ? 440 : 920), h: I(g.twoCol ? 70 : 44), fontSize: g.twoCol ? 17 : 14.5, bold: true, valign: 'top', ...lblOpts });
        if (i < g.stops.length - 1 && g.stops[i + 1].col === st.col){
          const b = g.stops[i + 1];
          if (g.horizontal) addLine(sl, st.cx + 50, st.cy, b.cx - 54, st.cy, { arrow: true, color: pal.accent });
          else addLine(sl, st.cx, st.cy + 34, st.cx, b.cy - 38, { arrow: true, color: pal.accent });
        }
      }); curClick = null;
    }
    else if (s.type === 'section'){
      const partNo = deck.slides.filter(x => x.type === 'section').findIndex(x => x.id === s.id) + 1;
      T(pad2(partNo), { x: I(880), y: I(380), w: I(360), h: I(320), fontFace: SERIF, fontSize: 160, bold: true,
        color: dark ? '24384A' : 'E1E8EE', align: 'right' });
      T('PART ' + pad2(partNo), { x: I(96), y: I(262), w: I(400), h: I(30), fontSize: 11, charSpacing: 4, color: C(pal.accent2) });
      T(s.headline || 'Section', { x: I(96), y: I(296), w: I(840), h: I(170), fontFace: SERIF, fontSize: pt(fitHeadlineFS(s.headline || 'Section', 840, 62, 38) * TS), bold: true, align: boxAlign('headline'), ...colorOpts(boxObj('headline')) });
    }
    else if (s.type === 'takeaway'){
      const tRows = takeawayRows(s, deck);
      if (tRows){
        // numbered full-width lines (as on screen)
        const chipW = 168;
        sl.addShape('roundRect', { x: I(640 - chipW / 2), y: I(50), w: I(chipW), h: I(30), rectRadius: 0.5, fill: { color: accBar } });
        T('KEY TAKEAWAY', { x: I(640 - chipW / 2), y: I(50), w: I(chipW), h: I(30), align: 'center', valign: 'middle',
          fontSize: 10, charSpacing: 3, bold: true, color: '06222F' });
        const ht = s.headline || 'Key takeaways';
        T(ht, { x: I(150), y: I(96), w: I(980), h: I(70), align: 'center', fontFace: SERIF, fontSize: pt(fitHeadlineFS(ht, 980, 46, 30)), bold: true });
        s.annotations.forEach((a, i) => { curClick = a.click || null;
          const r = tRows[i]; if (!r) return;
          const d = Math.round(r.fs * 0.95);
          sl.addText(String(i + 1), { shape: 'ellipse', x: I(r.x), y: I(r.y + r.fs * 0.3), w: I(d), h: I(d), align: 'center', valign: 'middle',
            fontSize: Math.max(9, pt(r.fs * 0.5)), bold: true, color: 'FFFFFF', fill: { color: accBar }, line: { type: 'none' } });
          const t = stripLeadNum(annDisplayText(a));
          T(t, { x: I(r.x + 46), y: I(r.y), w: I(r.w - 46), h: I(chipBoxH(t, r.w - 46, r.fs, 6)), fontSize: pt(r.fs), bold: true, valign: 'top' });
        }); curClick = null;
        if (s.callout) T(s.callout, { x: I(120), y: I(616), w: I(1040), h: I(50), fontSize: pt(24), italic: true, align: 'center', color: dark ? 'B9C8D6' : '5B6B7C' });
      }
      else if (s.layout === 'takeawayQuote'){
        T(s.callout || s.headline || '', { x: I(150), y: I(210), w: I(980), h: I(220), align: boxAlign('callout') || 'center',
          fontFace: SERIF, fontSize: 26 * TS, italic: true, bold: true, ...colorOpts(boxObj('callout')) });
        T(s.headline || '', { x: I(200), y: I(470), w: I(880), h: I(40), align: boxAlign('headline') || 'center', fontSize: 13 * TS, color: dark ? '9FB2C4' : '5B6B7C', ...colorOpts(boxObj('headline')) });
      } else {
        const chipW = 168;
        sl.addShape('roundRect', { x: I(640 - chipW / 2), y: I(150), w: I(chipW), h: I(34), rectRadius: 0.5, fill: { color: accBar } });
        T('KEY TAKEAWAY', { x: I(640 - chipW / 2), y: I(150), w: I(chipW), h: I(34), align: 'center', valign: 'middle',
          fontSize: 11, charSpacing: 3, bold: true, color: '06222F' });
        rule(608, 218, 64);
        T(s.headline || '', { x: I(150), y: I(258), w: I(980), h: I(220), align: boxAlign('headline') || 'center', fontFace: SERIF,
          fontSize: pt(fitHeadlineFS(s.headline || 'The one thing to remember', 980, 54, 32) * TS), bold: true, ...colorOpts(boxObj('headline')) });
        if (s.callout) T(s.callout, { x: I(190), y: I(488), w: I(900), h: I(64), align: boxAlign('callout') || 'center', italic: true, fontSize: 14 * TS, color: dark ? 'B9C8D6' : '5B6B7C', ...colorOpts(boxObj('callout')) });
        if (s.annotations.length){
          const n = s.annotations.length, gap = 24, w = Math.min(320, (1120 - (n - 1) * gap) / n);
          const startX = (1280 - (n * w + (n - 1) * gap)) / 2;
          s.annotations.forEach((a, i) => { curClick = a.click || null;
            const x = a.x != null ? a.x : (startX + i * (w + gap)), y = a.y != null ? a.y : 552, aw = a.w != null ? a.w : w;
            const fs = a.fs != null ? a.fs : 16 * TS;
            const textH = estimateAnnH(a.text) * 0.75;
            const cardH = Math.max(70, textH + 36);
            sl.addShape('roundRect', { x: I(x), y: I(y), w: I(aw), h: I(cardH), rectRadius: 0.07,
              fill: bgFill(a, dark ? '263747' : 'FFFFFF'), line: { color: accBar, width: 1.5 } });
            const badgeD = 22;
            sl.addShape('ellipse', { x: I(x + 14), y: I(y + 12), w: I(badgeD), h: I(badgeD), fill: { color: accBar } });
            sl.addText(String(i + 1), { x: I(x + 14), y: I(y + 12), w: I(badgeD), h: I(badgeD),
              align: 'center', valign: 'middle', fontFace: SERIF, fontSize: 11, bold: true, color: '06222F' });
            T(a.text, { x: I(x + 14 + badgeD + 8), y: I(y + 12), w: I(aw - 28 - badgeD), h: I(cardH - 20),
              fontSize: pt(fs), bold: true, valign: 'middle', align: a.align, ...textColor(a) });
          }); curClick = null;
        }
      }
    }
    else { // content — driven by the same layout geometry as the editor
      const L = contentLayout(s);

      // cinematic: full-bleed photo + dark scrim drawn first, white text on top
      const cine = L.fullBleed && s.images.length;
      if (cine){
        const im0 = s.images[0];
        const data0 = (im0.cutout && im0.cutSrc) ? im0.cutSrc : im0.src;
        if (data0.startsWith('data:')){
          sl.addImage({ data: data0, x: 0, y: 0, w: 13.333, h: 7.5, sizing: { type: 'cover', w: 13.333, h: 7.5 } });
          sl.addShape('rect', { x: 0, y: I(300), w: 13.333, h: I(420), fill: { color: '060C14', transparency: 15 }, line: { type: 'none' } });
          sl.addShape('rect', { x: 0, y: I(150), w: 13.333, h: I(150), fill: { color: '060C14', transparency: 55 }, line: { type: 'none' } });
          ink = 'FFFFFF';
        }
      }

      if (L.bigQuote){
        const qo = boxObj('callout'), ho = boxObj('headline');
        const qfs = qo.fs ? pt(qo.fs) : 26 * TS, hfs = ho.fs ? pt(ho.fs) : 13 * TS;
        const qw = qo.w || 980, qlines = Math.max(1, Math.ceil(String(s.callout || s.headline || '').length / Math.max(8, qw / ((qfs / 0.62) * 0.5))));
        const drawQ = () => {
          T(s.callout || s.headline || '', { x: I(qo.x != null ? qo.x : 150), y: I(qo.y != null ? qo.y : 210), w: I(qw),
            h: I(qo.y != null ? qlines * (qfs / 0.62) * 1.25 + 16 : 220), align: boxAlign('callout') || 'center',
            fontFace: SERIF, fontSize: qfs, italic: qo.italic != null ? !!qo.italic : true, bold: true, valign: 'top', ...colorOpts(qo) });
          T(s.headline || '', { x: I(ho.x != null ? ho.x : 150), y: I(ho.y != null ? ho.y : 470), w: I(ho.w || 980), h: I(Math.max(40, (hfs / 0.62) * 1.6)),
            align: boxAlign('headline') || 'center', fontSize: hfs, italic: !!ho.italic, valign: 'top', color: dark ? '9FB2C4' : '5B6B7C', ...colorOpts(ho) });
        };
        if (qo.front || ho.front) lateDraws.push(drawQ); else drawQ();
      } else {
        // a moved or resized headline (from the editor or a lecture bundle) keeps its place here too
        const hbo = boxObj('headline');
        const HB = { x: hbo.x != null ? hbo.x : L.headline.x, y: hbo.y != null ? hbo.y : L.headline.y,
          w: hbo.w || L.headline.w, fs: hbo.fs ? hbo.fs / TS : L.headline.fs };
        if (!s.anchor) rule(arrangeKind(s) === 'center' ? 613 : HB.x, Math.max(deck.frame ? 22 : 6, HB.y - 14), 54);
        T(s.headline || '', { x: I(HB.x), y: I(HB.y), w: I(HB.w), h: I(110),
          fontFace: SERIF, fontSize: pt(HB.fs * TS), bold: true, valign: 'top', align: boxAlign('headline'),
          ...((s.blocks || []).length ? { margin: 0 } : {}), ...colorOpts(hbo) });
        // roots (small, left) and pronunciation (centred) under the headline
        const below = HB.y + HB.fs * TS * 1.22 + 2;
        const rootsTxt = effRoots(s, deck);
        if (rootsTxt){
          const rb = boxObj('roots');
          // a placed roots line (bundle ETYM band) stays on one line, as on screen
          const lines = rb.y != null && s.bundle ? [rootsTxt.split(/\s*[;\n]\s*/).filter(Boolean).join('  ·  ')]
            : rootsTxt.split(/\s*[;\n]\s*/).filter(Boolean);
          T(lines.join('\n'), { x: I(rb.x != null ? rb.x : L.headline.x + 2), y: I(rb.y != null ? rb.y : below), w: I(rb.w || 560),
            h: I(lines.length * 23 + 8), fontFace: SERIF, fontSize: pt(rb.fs || 17), valign: 'top', ...textColor(rb) });
        }
        if (s.say){
          const sb = boxObj('say');
          T(`(${s.say})`, { x: I(sb.x != null ? sb.x : L.headline.x), y: I(sb.y != null ? sb.y : below - 4), w: I(sb.w || L.headline.w),
            h: I(40), fontFace: SERIF, fontSize: pt(sb.fs || 26), align: sb.align || 'center', valign: 'top', ...textColor(sb) });
        }

        if (L.annStyle === 'step' && L.timelineGeom){
          const g = L.timelineGeom;
          s.annotations.forEach((a, i) => { curClick = a.click || null;
            if (i >= maxAnns) return;
            const st = g.stops[i]; if (!st) return;
            const r = g.horizontal ? 36 : 26;
            sl.addText(String(i + 1), { shape: 'ellipse', x: I(st.cx - r), y: I(st.cy - r), w: I(r * 2), h: I(r * 2),
              align: 'center', fontFace: SERIF, fontSize: g.horizontal ? 18 : 13, color: C(pal.accent2),
              line: { color: accBar, width: 2 }, fill: { color: C(dark ? pal.darkSolid : pal.lightSolid) } });
            if (g.horizontal) T(a.text, { x: I(st.cx - 100), y: I(st.cy + 52), w: I(200), h: I(90), align: 'center', fontSize: 11, bold: true });
            else T(a.text, { x: I(st.cx + 54), y: I(st.cy - 16), w: I(900), h: I(40), fontSize: 13, bold: true });
            if (i < g.stops.length - 1){
              const b = g.stops[i + 1];
              if (g.horizontal) addLine(sl, st.cx + 48, st.cy, b.cx - 52, st.cy, { arrow: true, color: pal.accent });
              else addLine(sl, st.cx, st.cy + 32, st.cx, b.cy - 36, { arrow: true, color: pal.accent });
            }
          }); curClick = null;
        } else if (L.annStyle === 'table'){
          const grid = tableGrid(s).slice(0, maxAnns);
          const tblW = 1120, tblY = 166;
          const tblH = (s.callout ? 590 : 646) - tblY;
          const nCols = grid.length ? grid[0].length : 2;
          const colW = tableColWidths(nCols, tblW);
          const tfs = pt((grid.length > 6 ? 13 : grid.length > 4 ? 15 : 17) * TS);
          const rowFill = dark ? '18222E' : 'FFFFFF';
          const altFill = dark ? '1E2A38' : 'F2F6FA';
          const bodyCol = dark ? 'E4ECF3' : '24313D';
          const lineCol = dark ? '3A4A5C' : 'DBE4EC';
          const trows = grid.map((row, i) => row.map((cell, j) => ({
            text: hasFill(cell) ? fillRuns(cell, fv, dark) : cell,
            options: { bold: j === 0, color: j === 0 ? acc : bodyCol,
              fill: { color: i % 2 ? altFill : rowFill }, valign: 'middle', align: 'left' },
          })));
          if (trows.length)
            sl.addTable(trows, { x: I(80), y: I(tblY), w: I(tblW), h: I(tblH),
              colW: colW.map(w => I(w)), fontFace: SANS, fontSize: tfs, valign: 'middle',
              border: { type: 'solid', color: lineCol, pt: 0.5 }, margin: [3, 8, 3, 8], autoPage: false });
        } else {
          s.annotations.forEach((a, i) => { curClick = a.click || null;
            if (i >= maxAnns) return;
            const def = L.anns[i];
            if (L.annStyle === 'none' || L.annStyle === 'caption' || !def) return;
            const x = a.x != null ? a.x : def.x, y = a.y != null ? a.y : def.y;
            const w = a.w != null ? a.w : def.w, fs = a.fs != null ? a.fs : (def.fs || 19) * TS;
            if (L.annStyle === 'panel'){
              sl.addShape('roundRect', { x: I(x), y: I(y), w: I(w), h: I(def.h || 120), rectRadius: 0.06,
                fill: bgFill(a, dark ? '22303E' : 'FFFFFF'), line: { color: dark ? '3A4A5C' : 'E2E9EF', width: 0.75 } });
              T(pad2(i + 1), { x: I(x + 16), y: I(y + 10), w: I(70), h: I(30), fontFace: SERIF, fontSize: 14, bold: true, color: acc });
              const pp = panelParts(a), tfs = def.tfs || 22, dfs = def.dfs || 18;
              const tH = Math.ceil(fillLen(pp.title) * tfs * 0.56 / Math.max(80, w - 44)) * tfs * 1.3 + 6;
              T(pp.title, { x: I(x + 16), y: I(y + 44), w: I(w - 32), h: I(tH), fontSize: pt(tfs), bold: true, valign: 'top', align: a.align, ...textColor(a) });
              if (pp.detail)
                T(pp.detail, { x: I(x + 16), y: I(y + 50 + tH), w: I(w - 32), h: I(Math.max(24, (def.h || 120) - 60 - tH)), fontSize: pt(dfs), valign: 'top', color: dark ? 'AABBCB' : '5B6B7C', align: a.align, ...textColor(a) });
            } else if (L.annStyle === 'card'){
              // discrete bordered card with a numbered badge, like .lf-anncard
              const badgeD = 26;
              const textH = estimateAnnH(a.text);
              const hasFull = a.full && a.full.trim() !== a.text.trim();
              const fullH = hasFull ? estimateAnnH(a.full) * 0.75 : 0;
              const cardH = badgeD + 18 + textH + fullH;
              sl.addShape('roundRect', { x: I(x), y: I(y), w: I(w), h: I(cardH), rectRadius: 0.07,
                fill: bgFill(a, dark ? '263747' : 'FFFFFF'), line: { color: acc, width: 1.25 } });
              sl.addShape('ellipse', { x: I(x + 16), y: I(y + 12), w: I(badgeD), h: I(badgeD), fill: { color: accBar } });
              sl.addText(String(i + 1), { x: I(x + 16), y: I(y + 12), w: I(badgeD), h: I(badgeD),
                align: 'center', valign: 'middle', fontFace: SERIF, fontSize: 11, bold: true, color: '06222F' });
              T(a.text, { x: I(x + 16), y: I(y + 12 + badgeD + 8), w: I(w - 32), h: I(textH), fontSize: pt(fs), bold: true, valign: 'top', align: a.align, ...textColor(a) });
              if (hasFull)
                T(a.full, { x: I(x + 16), y: I(y + 12 + badgeD + 8 + textH), w: I(w - 32), h: I(fullH),
                  fontSize: Math.max(8, pt(fs) - 4), color: dark ? 'AABBCB' : '5B6B7C', italic: true, valign: 'top', align: a.align, ...textColor(a) });
              if (L.connectors && arrowC){
                const fig = figRectOf(s);
                const { a: A, t: Tg } = annLeader(fig, a, { x, y }, w, cardH);
                addLine(sl, A.x, A.y, Tg.x, Tg.y, { color: arrowC, width: 2, arrow: true });
              }
            } else if (L.annStyle === 'label' && (def.banner ? effBottomStyle(s, deck) === 'open' : effLabelStyle(s, deck, a) === 'plain')){
              // plain label / open bottom line: serif text straight on the slide, no box
              const dispText = L.scene ? a.text : annDisplayText(a);
              const pfs = def.banner ? openBottomFs(dispText) * TS : fs;
              T(dispText, { x: I(x), y: I(y), w: I(w), h: I(chipBoxH(dispText, w, pfs, 4)), fontFace: SERIF,
                fontSize: pt(pfs), valign: 'top', align: a.align || def.align || (def.banner ? 'right' : undefined),
                ...(L.profile && !def.banner ? { color: 'FFFFFF' } : {}), ...textColor(a) });
            } else if (L.annStyle === 'label'){
              // filled "chip" label — dark fill/white text by default, or a
              // beige/dark pairing when chip is set to 'light'; the slide's one
              // big takeaway (CALLOUT or last point) gets the bottom-banner variant
              const isLight = a.chip === 'light';
              const padY = def.banner ? 18 : 12;
              const dispText = annDisplayText(a);
              const boxH = chipBoxH(dispText, w, fs, padY);
              // over a background photo, make the dark chip nearly opaque so
              // white text stays legible (matches the .has-bg CSS rule)
              const chipTransp = isLight ? 0 : (deck.background && deck.background.src ? 8 : 28);
              sl.addShape('roundRect', { x: I(x), y: I(y), w: I(w), h: I(boxH), rectRadius: 0.05,
                fill: { color: a.bg ? C(a.bg) : projLight ? 'FFFFFF' : (isLight ? 'F6EFE2' : '0A121C'), transparency: (a.bg || projLight) ? 0 : chipTransp },
                line: projLight ? { color: 'C3CCD4', width: 1 } : { type: 'none' } });
              sl.addShape('rect', { x: I(x), y: I(y), w: I(def.banner ? 6 : 4), h: I(boxH), fill: { color: accBar } });
              T(dispText, { x: I(x + 14), y: I(y), w: I(w - 22), h: I(boxH), fontSize: pt(fs), bold: true,
                valign: 'middle', align: a.align, color: a.color ? C(a.color) : ((isLight || projLight) ? '23303D' : 'FFFFFF') });
              if (L.connectors && !def.banner && arrowC){
                const fig = figRectOf(s);
                const { a: A, t: Tg } = annLeader(fig, a, { x, y }, w, boxH);
                addLine(sl, A.x, A.y, Tg.x, Tg.y, { color: arrowC, width: 2, arrow: true });
              }
            } else {
              // list — accent bar + text (a whole-point annotation is open space on the projector)
              if (isAnnotationPoint(a) && fv === 'projector') return;
              if (L.board){
                const t = L.numbered ? (i + 1) + '.  ' + stripLeadNum(annDisplayText(a)) : annDisplayText(a);
                T(t, { x: I(x), y: I(y), w: I(w), h: I(chipBoxH(t, w, fs, 6)), fontSize: pt(fs), bold: true, valign: 'top', align: a.align, ...colorOpts(a) });
                return;
              }
              sl.addShape('rect', { x: I(x), y: I(y), w: I(22), h: I(3), fill: { color: acc } });
              const labelH = estimateAnnH(a.text);
              T(a.text, { x: I(x - 2), y: I(y + 8), w: I(w + 6), h: I(labelH), fontSize: pt(fs), bold: true, valign: 'top', align: a.align, ...colorOpts(a) });
              if (L.annDetail && a.full && a.full.trim() !== a.text.trim())
                T(a.full, { x: I(x - 2), y: I(y + 8 + labelH), w: I(w + 6), h: I(estimateAnnH(a.full) * 0.75),
                  fontSize: Math.max(8, pt(fs) - 4), color: dark ? 'AABBCB' : '5B6B7C', italic: true, valign: 'top', align: a.align, ...textColor(a) });
              if (L.connectors && arrowC){
                const fig = figRectOf(s);
                const { a: A, t: Tg } = annLeader(fig, a, { x, y }, w, estimateAnnH(a.text));
                addLine(sl, A.x, A.y, Tg.x, Tg.y, { color: arrowC, width: 2, arrow: true });
              }
            }
          }); curClick = null;
        }
        if (s.callout && L.callout){
          if (L.callout.banner && effBottomStyle(s, deck) === 'open'){
            const cobj = boxObj('callout');
            const ofs = openBottomFs(s.callout) * TS;
            const cx = cobj.x != null ? cobj.x : L.callout.x, cy = cobj.y != null ? cobj.y : L.callout.y;
            const cw = cobj.w != null ? cobj.w : L.callout.w;
            T(s.callout, { x: I(cx), y: I(cy), w: I(cw), h: I(chipBoxH(s.callout, cw, ofs, 4)), fontFace: SERIF,
              fontSize: pt(cobj.fs || ofs), valign: 'top', align: boxAlign('callout') || 'right', ...textColor(cobj) });
          } else if (L.callout.banner){
            const cobj = boxObj('callout');
            const isLight = cobj.chip === 'light';
            const padY = 18;
            const calloutFs = (L.callout.fs || 22) * TS;
            const boxH = chipBoxH(s.callout, L.callout.w, calloutFs, padY);
            sl.addShape('roundRect', { x: I(L.callout.x), y: I(L.callout.y), w: I(L.callout.w), h: I(boxH), rectRadius: 0.05,
              fill: { color: cobj.bg ? C(cobj.bg) : projLight ? 'FFFFFF' : (isLight ? 'F6EFE2' : '0A121C'), transparency: (cobj.bg || projLight) ? 0 : (isLight ? 0 : 28) },
              line: projLight ? { color: 'C3CCD4', width: 1 } : { type: 'none' } });
            sl.addShape('rect', { x: I(L.callout.x), y: I(L.callout.y), w: I(6), h: I(boxH), fill: { color: accBar } });
            T(s.callout, { x: I(L.callout.x + 14), y: I(L.callout.y), w: I(L.callout.w - 22), h: I(boxH), fontSize: pt(calloutFs), bold: true,
              valign: 'middle', align: boxAlign('callout'), color: cobj.color ? C(cobj.color) : ((isLight || projLight) ? '23303D' : 'FFFFFF') });
          } else {
            // a moved / resized bottom line (editor or lecture bundle) keeps its place
            const cb = boxObj('callout');
            const cx = cb.x != null ? cb.x : L.callout.x, cy = cb.y != null ? cb.y : L.callout.y, cw = cb.w != null ? cb.w : L.callout.w;
            const cfs = cb.fs ? cb.fs : (L.callout.fs || 18) * TS;
            if (L.callout.board){
              // the same thin line above the words as on screen
              if (arrangeKind(s) === 'idea' && s.arr.panel){
                const pn = s.arr.panel, n = blockLines(s.callout, cfs, cw * 0.94, true, true);
                sl.addShape('rect', { x: I(pn.x), y: I(pn.y), w: I(pn.w), h: I(pn.h), fill: dark ? { color: 'FFFFFF', transparency: 92 } : { color: C(pal.darkSolid || '#101828') }, line: { type: 'none' } });
                T(s.callout, { x: I(cx), y: I(pn.y + 12), w: I(cw), h: I(pn.h - 24), valign: 'middle', margin: 0, fontFace: SERIF, bold: true, fontSize: pt(cfs * 0.96), align: boxAlign('callout'), ...colorOpts(cb) });
              } else {
              if (!poster) sl.addShape('rect', { x: I(cx), y: I(cy), w: I(cw), h: I(3), fill: { color: accBar } });
              T(s.callout, { x: I(cx), y: I(cy + (poster ? 0 : 17)), w: I(cw), h: I(Math.max(40, cfs * 1.6)), valign: 'top', margin: 0, italic: !!cb.italic,
                bold: cb.weight ? cb.weight >= 600 : true, fontSize: pt(cfs), align: boxAlign('callout'), ...colorOpts(cb) });
              }
            } else {
            sl.addShape('rect', { x: I(cx), y: I(cy), w: I(4), h: I(Math.max(40, cfs * 1.6)), fill: { color: accBar } });
            T(s.callout, { x: I(cx + 12), y: I(cy), w: I(cw - 16), h: I(Math.max(40, cfs * 1.6)), valign: 'top', italic: cb.italic != null ? !!cb.italic : true,
              bold: cb.weight ? cb.weight >= 600 : false, fontSize: pt(cfs), align: boxAlign('callout'), ...colorOpts(cb) });
            }
          }
        }
      }
    }

    // recurring deck overlays (rendered on every matching slide)
    (deck.overlays || []).forEach(o => {
      if (o.type && o.type !== 'text') return;
      if (o.scope && o.scope !== 'all' && o.scope !== s.type) return;
      const fs = o.fs || 20;
      const autoW = Math.min(TEXT_AUTO_MAX, Math.max(40, Math.round((o.text || ' ').length * fs * 0.56)));
      const w = o.w != null ? o.w : autoW;
      const charsPerLine = Math.max(4, Math.floor(w / (fs * 0.56)));
      const lines = Math.max(1, Math.ceil((o.text || ' ').length / charsPerLine));
      T(o.text, { x: I(o.x), y: I(o.y), w: I(w), h: I(lines * fs * 1.3 + 10),
        fontSize: pt(fs), bold: true, italic: !!o.italic, valign: 'top', align: o.align, ...colorOpts(o) });
    });

    // images (only embeddable ones survive into PPTX)
    const cl = contentLayout(s);
    const cineFirst = (cl.fullBleed && s.images.length) ? s.images[0] : null;
    // drawn in layer order (z_index), so an inset circle or cut-out can sit over a main picture's rim
    const layered = s.images.map((im, k) => ({ im, z: im.z != null ? im.z : 10 + k })).sort((p1, p2) => p1.z - p2.z).map(o => o.im);
    for (const im of layered){
      if (im === cineFirst) continue;   // already drawn full-bleed beneath the text
      curClick = im.click || null;
      if (im.draw){
        // board drawing: a frame, with the drawing in it except on the projector
        sl.addShape('roundRect', { x: I(im.x), y: I(im.y), w: I(im.w), h: I(im.h), rectRadius: 0.06,
          fill: fv === 'projector' ? { type: 'none' } : { color: 'FFFFFF' },
          line: { color: dark ? '8899AA' : 'A9B4BE', width: 1.5 } });
        const png = drawPng.get(im.id);
        if (png) sl.addImage({ data: png, altText: imgAlt(s, im), x: I(im.x + 6), y: I(im.y + 6), w: I(im.w - 12), h: I(im.h - 12) });
        else if (fv !== 'projector' && (im.drawText || im.drawFile))
          sl.addText(im.drawText || im.drawFile, { x: I(im.x + 12), y: I(im.y + 12), w: I(im.w - 24), h: I(im.h - 24),
            fontFace: SANS, fontSize: 14, italic: true, color: '3B4A57', align: 'center', valign: 'middle' });
        continue;
      }
      const data = (im.cutout && im.cutSrc) ? im.cutSrc : im.src;
      if (!data.startsWith('data:')) continue;
      const alt = imgAlt(s, im);
      if (im.edge && im.shape && !im.cutout){
        sl.addImage({ data: await shapeToPNG(data, im, im.shape === 'pill' ? '#ffffff' : (dark ? pal.accent : pal.accentInk || pal.accent)), altText: alt, x: I(im.x), y: I(im.y), w: I(im.w), h: I(im.h) });
      } else if (im.edge && !im.cutout){
        sl.addImage({ data: await cropToBox(data, im.w, im.h, im.focus != null ? im.focus : 0.5), altText: alt, x: I(im.x), y: I(im.y), w: I(im.w), h: I(im.h) });
      } else if (poster && !im.cutout && (im.oval || im.border)){
        // the poster look: square corners, a flat white edge, no shadow (as on screen)
        const b = im.borderW != null ? im.borderW : 5;
        if (b) sl.addShape('rect', { x: I(im.x), y: I(im.y), w: I(im.w), h: I(im.h), fill: { color: C(im.borderColor || '#FFFFFF') }, line: { type: 'none' } });
        sl.addImage({ data: await cropToBox(data, im.w - 2 * b, im.h - 2 * b, im.focus != null ? im.focus : 0.5), altText: alt, x: I(im.x + b), y: I(im.y + b), w: I(im.w - 2 * b), h: I(im.h - 2 * b) });
      } else if (im.oval && !im.cutout){
        // oval vignette: white ring behind, photo cropped to an ellipse inside it
        const b = im.borderW != null ? im.borderW : 5;
        sl.addShape('ellipse', { x: I(im.x), y: I(im.y), w: I(im.w), h: I(im.h), fill: { color: C(im.borderColor || '#FFFFFF') }, line: { type: 'none' },
          ...(im.flat ? {} : { shadow: { type: 'outer', color: '060E18', blur: 9, offset: 3, angle: 90, opacity: 0.34 } }) });
        sl.addImage({ data, altText: alt, x: I(im.x + b), y: I(im.y + b), w: I(im.w - 2 * b), h: I(im.h - 2 * b),
          rounding: true, sizing: { type: 'cover', w: I(im.w - 2 * b), h: I(im.h - 2 * b) } });
      } else if (im.border && !im.cutout){
        // white frame drawn behind, photo inset by the border width (matches the editor)
        const b = im.borderW != null ? im.borderW : 7;
        sl.addShape(im.borderW != null || im.flat ? 'rect' : 'roundRect', { x: I(im.x), y: I(im.y), w: I(im.w), h: I(im.h), rectRadius: 0.03,
          fill: { color: C(im.borderColor || '#FFFFFF') }, line: { type: 'none' },
          ...(im.flat ? {} : { shadow: { type: 'outer', color: '060E18', blur: 9, offset: 3, angle: 90, opacity: 0.34 } }) });
        sl.addImage({ data, altText: alt, x: I(im.x + b), y: I(im.y + b), w: I(im.w - 2 * b), h: I(im.h - 2 * b),
          sizing: { type: 'cover', w: I(im.w - 2 * b), h: I(im.h - 2 * b) } });
      } else {
        const back = imageBacking(im, dark, bgHere);
        if (back === 'paper') sl.addShape('rect', { x: I(im.x - 16), y: I(im.y - 16), w: I(im.w + 32), h: I(im.h + 32), fill: { color: 'FAF8F3' }, line: { type: 'none' } });
        else if (back) sl.addImage({ data: softPatchURL(im.w, im.h, 40), altText: '', x: I(im.x - 40), y: I(im.y - 40), w: I(im.w + 80), h: I(im.h + 80) });
        sl.addImage({ data, altText: alt, x: I(im.x), y: I(im.y), w: I(im.w), h: I(im.h),
          sizing: { type: im.cutout ? 'contain' : 'cover', w: I(im.w), h: I(im.h) } });
      }
    }
    curClick = null;
    lateDraws.forEach(f => f());

    // free arrows, on top of the pictures: one editable curved shape each (story arrows: a
    // white line over a dark outline)
    (s.arrows || []).forEach(a => {
      curClick = a.click || null;
      const story = a.style === 'story';
      const col = a.color || (story ? '#FFFFFF' : (dark ? '#E9F1F8' : '#1F2D3A'));
      const w = story ? (a.width || 16) * 0.62 : (a.width || 3);
      const c = arrowCtrl(a);
      const xs = [a.from.x, a.to.x, ...(a.bend ? [c.x] : [])], ys = [a.from.y, a.to.y, ...(a.bend ? [c.y] : [])];
      const x0 = Math.min(...xs), y0 = Math.min(...ys);
      const gw = Math.max(2, Math.max(...xs) - x0), gh = Math.max(2, Math.max(...ys) - y0);
      const end = { x: I(a.to.x - x0), y: I(a.to.y - y0) };
      const pts = [{ x: I(a.from.x - x0), y: I(a.from.y - y0) },
        a.bend ? { ...end, curve: { type: 'quadratic', x1: I(c.x - x0), y1: I(c.y - y0) } } : end];
      const passes = story ? [{ color: '#111820', width: w + 4 }, { color: col, width: w }] : [{ color: col, width: w }];
      for (const ps of passes)
        sl.addShape('custGeom', { x: I(x0), y: I(y0), w: I(gw), h: I(gh), points: pts,
          line: { color: C(ps.color), width: ps.width, endArrowType: 'triangle', cap: 'round' } });
    });
    curClick = null;
    // highlight rings (solid or dashed)
    (s.rings || []).forEach(r => {
      curClick = r.click || null;
      sl.addShape('ellipse', { x: I(r.x), y: I(r.y), w: I(r.w), h: I(r.h), fill: { color: 'FFFFFF', transparency: 100 },
        line: { color: C(r.color || '#ffffff'), width: Math.max(1, (r.width || 5) * 0.62), ...(r.dash ? { dashType: 'dash' } : {}) } });
    });
    curClick = null;
    // lecture-bundle marks: lines, brackets, a big X
    const seg = (x1, y1, x2, y2, col, wpt, dash) => {
      const dx = x2 - x1, dy = y2 - y1;
      sl.addShape('line', { x: I(Math.min(x1, x2)), y: I(Math.min(y1, y2)), w: Math.max(I(Math.abs(dx)), 0.01), h: Math.max(I(Math.abs(dy)), 0.01),
        flipH: (dx < 0) !== (dy < 0), line: { color: C(col), width: wpt, cap: 'round', ...(dash ? { dashType: 'dash' } : {}) } });
    };
    (s.marks || []).forEach(mk => {
      curClick = mk.click || null;
      const col = mk.color || '#ffffff', wpt = Math.max(1, (mk.width || 3) * 0.75);
      if (mk.kind === 'line') seg(mk.x1, mk.y1, mk.x2, mk.y2, col, wpt, mk.dash);
      else if (mk.kind === 'cross'){
        const ix = mk.w * 0.1, iy = mk.h * 0.1;
        const x1 = mk.x + ix, y1 = mk.y + iy, x2 = mk.x + mk.w - ix, y2 = mk.y + mk.h - iy;
        for (const [cc, ww] of [['#FFFFFF', wpt + 3.5], [col, wpt]]){ seg(x1, y1, x2, y2, cc, ww); seg(x2, y1, x1, y2, cc, ww); }
      } else if (mk.kind === 'bracket'){
        const t = Math.max(10, Math.min(22, (mk.side === 'left' || mk.side === 'right' ? mk.w : mk.h) || 14));
        let P;
        if (mk.side === 'right') P = [[0, 0], [t, 0], [t, mk.h], [0, mk.h]];
        else if (mk.side === 'top') P = [[0, t], [0, 0], [mk.w, 0], [mk.w, t]];
        else if (mk.side === 'bottom') P = [[0, 0], [0, t], [mk.w, t], [mk.w, 0]];
        else P = [[t, 0], [0, 0], [0, mk.h], [t, mk.h]];
        const bw = Math.max(2, ...P.map(q => q[0])), bh = Math.max(2, ...P.map(q => q[1]));
        sl.addShape('custGeom', { x: I(mk.x), y: I(mk.y), w: I(bw), h: I(bh), points: P.map(q => ({ x: I(q[0]), y: I(q[1]) })),
          line: { color: C(col), width: wpt } });
        if (mk.label){
          const lp = bracketLabelPos(mk, t);
          if (lp.rotate)
            sl.addText(mk.label, { x: I(lp.x - mk.h / 2), y: I(lp.y - 14), w: I(mk.h), h: I(28), rotate: 270, align: 'center',
              fontFace: SERIF, fontSize: 11, italic: true, bold: true, color: C(col) });
          else
            sl.addText(mk.label, { x: I(lp.x - 200), y: I(lp.y - 22), w: I(400), h: I(28), align: 'center',
              fontFace: SERIF, fontSize: 11, italic: true, bold: true, color: C(col) });
        }
      }
    });
    curClick = null;
    if (arrangeKind(s) === 'path'){
      const d = pathDots(s), col = C(dark ? pal.accent : pal.accentInk || pal.accent);
      if (d.length) sl.addShape('line', { x: I(d[0].x + 13), y: I(d[0].y), w: I(1200 - d[0].x - 13), h: 0, line: { color: col, width: 2.25 } });
      for (const q of d){ curClick = q.click || null; sl.addShape('ellipse', { x: I(q.x + 3), y: I(q.y - 10), w: I(20), h: I(20), fill: { color: dark ? C(pal.darkSolid || '#101828') : 'FFFFFF' }, line: { color: col, width: 4.5 } }); }
      curClick = null;
    }
    // the running anchor line beside the headline's accent rule
    if (s.anchor){
      const own = planned && s.look.anchor, ap = own || anchorPos(s);
      if (own) T(mathToPlainText(s.anchor), { x: I(ap.x), y: I(ap.y), w: I(ap.w), h: I(posterLines(s.anchor, 17, ap.w, 600) * 21 + 4), fontSize: 11.5, bold: true, margin: 0, valign: 'top' });
      else T(mathToPlainText(s.anchor), { x: I(ap.x), y: I(ap.y - 2), w: I(arrangeKind(s) === 'center' ? s.boxes.headline.w : 760), h: I(26), ...(arrangeKind(s) === 'center' ? { align: 'center' } : {}), fontSize: 10, bold: true, italic: true,
        color: C(dark ? pal.accent2 : (pal.accentInk || pal.accent)), valign: 'top', shadow: undefined, ...((s.blocks || []).length ? { margin: 0 } : {}) });
    }

    // free-floating text boxes (over the pictures, as in the editor)
    (s.texts || []).forEach(t => {
      curClick = t.click || null;
      const fs = t.fs || 32;
      // auto-fit boxes have no stored width — estimate one from the text so the
      // PPTX box hugs the content the same way the editor does
      const autoW = Math.min(TEXT_AUTO_MAX, Math.max(40, Math.round((t.text || ' ').length * fs * 0.56)));
      const w = t.w != null ? t.w : autoW;
      const charsPerLine = Math.max(4, Math.floor(w / (fs * 0.56)));
      // a photo's name tag on an arranged slide was measured when it was placed
      const lines = t.o0 ? Math.max(1, blockLines(t.text, fs, w, false, true)) : Math.max(1, Math.ceil((t.text || ' ').length / charsPerLine));
      T(t.text, { x: I(t.x), y: I(t.y), w: I(w), h: I(lines * fs * 1.3 + 10),
        fontSize: pt(fs), bold: true, italic: !!t.italic, valign: 'top', align: t.align, ...colorOpts(t),
        ...(t.bg && /rgba/.test(t.bg) ? { fill: fillOf(t.bg) } : {}) });
    });
    curClick = null;

    // TEXT_BLOCKS: one text box each (heading + explanation as two paragraphs), a step's
    // numeral in its own box, and a leader line with a dot for pointer_to
    (s.blocks || []).forEach(b => {
      curClick = b.click || null;
      const ptB = (px, serif) => b.flowed ? Math.max(8, Math.round(px * (serif ? 0.64 : 0.7))) : pt(px);   // near screen size: the column was measured to fit
      const c = blockColors(b.accent, pal, dark), ex = isExampleBlock(b);
      if (b.style === 'step' || (b.style === 'stat' && b.flowed)) c.acc = blockColors('ochre', pal, dark).acc;
      if (b.color) c.ink = b.color;
      const bodyInk = b.color || (poster ? POSTER_INK : blockBodyInk(dark, bgHere));
      const runsOf = (text, o) => hasFill(text)
        ? fillRuns(mathToPlainText(text), fv, dark).map(r => ({ text: r.text, options: { ...o, ...(r.options || {}) } }))
        : [{ text: mathToPlainText(text), options: { ...o } }];
      const pw = b.w - (b.style === 'step' ? blockStepCol(b) : 0), ttl = s.type === 'title' || (planned && s.look.kind === 'fine');
      const hOpts = { fontFace: SERIF, fontSize: poster ? posterPt(b.headline, b.hfs, pw, ttl ? 500 : 700, -0.01) : ptB(b.hfs, true), bold: poster && ttl ? false : b.style !== 'step' || !!b.body,
        color: C(b.style === 'stat' && !BLOCK_NUM_RE.test(b.headline) ? (b.color || c.acc) : b.style === 'strike' ? c.muted : c.ink),
        ...(b.style === 'strike' ? { strike: 'sngStrike' } : {}) };
      const bOpts = { fontFace: ex ? SERIF : SANS, fontSize: poster ? posterPt(b.body, b.bfs, pw, 400) : ptB(b.bfs, ex), bold: false, italic: ex && !poster, color: C(isBareStep(b) ? c.ink : bodyInk) };
      const runs = [], sm = b.style === 'step' && BLOCK_STEP_RE.exec(b.headline || '');
      const pad = sm && (sm[2] || isBareStep(b)) ? blockStepCol(b) : 0;
      if (ex){
        runs.push(...runsOf(b.headline.replace(/\s*:\s*$/, '') + ': ', bOpts));
      } else if (b.headline){
        if (sm){
          const num = { text: String(+sm[1]), options: { ...hOpts, bold: !!poster, fontSize: ptB(b.hfs * 1.35, true), color: C(c.acc) } };
          if (pad){
            sl.addText([num], { x: I(b.x), y: I(b.y - b.hfs * 0.3), w: I(pad), h: I(b.hfs * 1.7), align: 'left', valign: 'top', margin: 0, shadow: undefined });
            if (sm[2]) runs.push(...runsOf(sm[2], hOpts));
          } else runs.push(num);
        } else if (b.style === 'stat' && !hasFill(b.headline) && !b.headline.includes('$')){
          b.headline.split(BLOCK_NUM_RE).forEach((t, i) => { if (t) runs.push({ text: t, options: i % 2
            ? { ...hOpts, color: C(c.acc), fontSize: ptB(b.hfs * (b.flowed ? BLOCK_NUM_K : 1), true) } : { ...hOpts } }); });
        } else runs.push(...runsOf(b.headline, hOpts));
        if (b.body && runs.length) runs[runs.length - 1].options = { ...runs[runs.length - 1].options, breakLine: true };
      }
      if (b.body) runs.push(...runsOf(b.body, bOpts));
      // height: the block's own box, or enough for its lines
      const h = Math.max(b.h || 0, blockTextH({ ...b, w: b.w - pad }) + 8);
      if (runs.length) sl.addText(runs, { x: I(b.x + pad), y: I(b.y), w: I(b.w - pad), h: I(h), fontFace: SANS,
        align: s.type === 'title' ? 'left' : b.align, valign: 'top', margin: 0, paraSpaceAfter: 3, shadow: undefined });
      const L = blockPointerLine(b);
      if (L){
        const col = C(/ochre|accent|gold/.test(b.accent) ? c.acc : c.ink);
        sl.addShape('line', { x: I(Math.min(L.x1, L.x2)), y: I(Math.min(L.y1, L.y2)), w: I(Math.abs(L.x2 - L.x1)), h: I(Math.abs(L.y2 - L.y1)),
          flipH: (L.x2 < L.x1) !== (L.y2 < L.y1) ? true : undefined, line: { color: col, width: 1.5 } });
        sl.addShape('ellipse', { x: I(L.x2 - 5), y: I(L.y2 - 5), w: I(10), h: I(10), fill: { color: col }, line: { color: dark ? '0B1620' : 'FFFFFF', width: 1 } });
      }
    });
    curClick = null;

    // figure-grid captions, drawn on top of their own photo
    if (cl.annStyle === 'caption'){
      s.annotations.forEach((a, i) => { curClick = a.click || null;
        if (i >= maxAnns) return;
        const def = cl.anns[i];
        if (!def) return;
        const x = a.x != null ? a.x : def.x, y = a.y != null ? a.y : def.y;
        const w = a.w != null ? a.w : def.w, fs = a.fs != null ? a.fs : (def.fs || 17);
        const h = def.h || 44;
        sl.addShape('roundRect', { x: I(x), y: I(y), w: I(w), h: I(h), rectRadius: 0.05,
          fill: { color: (a.bg ? C(a.bg) : '0A121C'), transparency: a.bg ? 0 : 35 }, line: { type: 'none' } });
        T(a.text, { x: I(x + 10), y: I(y), w: I(w - 20), h: I(h), align: a.align || 'center', valign: 'middle',
          fontSize: pt(fs), bold: true, color: a.color ? C(a.color) : 'FFFFFF' });
      }); curClick = null;
    }

    // footer + attribution — pulled up clear of the frame border when present
    const footY = deck.frame && !poster ? 672 : 688;
    const edgeL = planned && s.look.foot ? s.look.foot - 26 : (edgePhoto(s) || {}).left || 0;
    sl.addText(`${idx + 1} / ${deck.slides.length}`, { x: I(edgeL + 20), y: I(footY), w: I(80), h: I(24), fontSize: 8, color: poster ? C(POSTER_INK) : dark ? '7E8FA0' : '8A98A6' });
    const attrs = s.images.filter(im => im.attr && im.attr.author)
      .map(im => `${im.attr.author} / ${im.attr.sourceName} (${im.attr.license})`);
    if (attrs.length)
      sl.addText('Photo: ' + [...new Set(attrs)].join(' · '), { x: I(edgeL + 84), y: I(footY), w: I(1000 - edgeL), h: I(24), fontSize: 7.5, color: dark ? '7E8FA0' : '8A98A6' });
    if (s.notes) sl.addNotes(s.notes);
    const shaped = s.arr && s.images.find(m => m.edge && !m.cutout && (m.shape === 'slant' || m.shape === 'circle'));
    addFrame(sl, dark, bgHere, shaped ? { shaped } : wrapBand(s) ? { band: wrapBand(s) } : edgePhoto(s));
    } // end revStep inner loop (cinematic reveal)
  } // end deck.slides for-of

  // credits slide
  const attrs = collectAttributions(deck);
  if (attrs.length){
    const sl = p.addSlide();
    sl.background = { color: C(pal.darkSolid) };
    if (!deck.bgFirstOnly) addBackground(sl, -1);
    sl.addShape('rect', { x: I(96), y: I(74), w: I(54), h: I(5), fill: { color: C(pal.accent) } });
    sl.addText('Image credits', { x: I(96), y: I(88), w: I(800), h: I(70), fontFace: SERIF, fontSize: 28, bold: true, color: 'EDF3F9' });
    sl.addText(attrs.map(a => `Slide ${a.slide} — ${a.author} · ${a.sourceName} · ${a.license}${a.pageUrl ? ' · ' + a.pageUrl : ''}`).join('\n'),
      { x: I(96), y: I(180), w: I(1090), h: I(480), fontSize: 10.5, color: 'C6D3DF', valign: 'top' });
    addFrame(sl, true);
  }

  if (usedClicks){
    // add the "Appear on click" animations PptxGenJS can't write itself
    const buf = await p.write({ outputType: 'arraybuffer' });
    const blob = await addClickAnimations(buf);
    if (opts.asBlob) return blob;
    downloadBlob(opts.fileName || (safeName(deck.title) + '.pptx'), blob);
    toast('PowerPoint downloaded');
    return;
  }
  if (opts.asBlob) return await p.write({ outputType: 'blob' });
  await p.writeFile({ fileName: opts.fileName || (safeName(deck.title) + '.pptx') });
  toast('PowerPoint downloaded');
}

function guardDeck(){
  if (!state.deck || !state.deck.slides.length){ toast('Build a deck from an outline first'); return false; }
  return true;
}

/* ================= present mode ================= */

let presenting = false, presentIdx = 0, presentNotesOn = false;
let presentNode = null, presentSteps = [], presentReveal = 0;

function startPresent(){
  if (!guardDeck()) return;
  presenting = true;
  presentIdx = state.cur;
  presentReveal = 0;
  $('#present-overlay').hidden = false;
  document.documentElement.requestFullscreen?.().catch(() => {});
  renderPresent();
}
function stopPresent(){
  presenting = false;
  $('#present-overlay').hidden = true;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
/* dir: 0 = no transition (initial open / resize), +1 = advancing to the
   next slide, -1 = going back to the previous slide. The outgoing and
   incoming slides cross-fade with a directional push so navigating
   backwards feels like the mirror image of going forwards. */
function renderPresent(dir = 0){
  const deck = state.deck;
  presentIdx = clamp(presentIdx, 0, deck.slides.length - 1);
  const stage = $('#present-stage');
  const sc = Math.min(innerWidth / SLIDE_W, (innerHeight - 10) / SLIDE_H);
  stage.style.width = (SLIDE_W * sc) + 'px';
  stage.style.height = (SLIDE_H * sc) + 'px';
  const slide = deck.slides[presentIdx];
  const node = renderSlide(slide, deck, { index: presentIdx, total: deck.slides.length, fillView: deck.fillIn ? 'projector' : undefined });
  if (deck.motion) node.classList.add('lf-motion');
  node.style.transformOrigin = 'top left';

  const prevNode = presentNode;
  const animate = dir !== 0 && prevNode && prevNode.parentNode === stage;

  if (animate){
    // place the incoming slide off to the side it's entering from, then
    // transition both slides toward their resting positions next frame
    const offscreen = dir > 0 ? '100%' : '-100%';
    node.style.transition = 'none';
    node.style.transform = `scale(${sc}) translateX(${offscreen})`;
    stage.appendChild(node);
    prevNode.style.transition = 'none';
    prevNode.style.transform = `scale(${sc}) translateX(0)`;
    // force layout so the "no transition" starting positions are committed
    // before we switch transitions on and move toward the resting positions
    void node.offsetWidth;
    requestAnimationFrame(() => {
      prevNode.style.transition = node.style.transition = 'transform .38s ease, opacity .38s ease';
      prevNode.style.transform = `scale(${sc}) translateX(${dir > 0 ? '-100%' : '100%'})`;
      prevNode.style.opacity = '0';
      node.style.transform = `scale(${sc}) translateX(0)`;
    });
    prevNode.addEventListener('transitionend', () => prevNode.remove(), { once: true });
  } else {
    stage.innerHTML = '';
    node.style.transform = `scale(${sc})`;
    stage.appendChild(node);
  }
  presentNode = node;
  // sequential reveal: each annotation / panel is a build step you advance into
  // the takeaway banner (Annotated figure) is always shown, not a build step
  const clicked = Array.from(node.querySelectorAll('[data-click]'));
  if (clicked.length){
    // click=1, 2, 3…: everything sharing a number appears together, in number order
    const order = [...new Set(clicked.map(n => +n.dataset.click))].sort((a, b) => a - b);
    presentSteps = order.map(k => clicked.filter(n => +n.dataset.click === k));
  } else
    presentSteps = deck.motion ? Array.from(node.querySelectorAll('.lf-ann, .lf-panel')).filter(n => !n.classList.contains('lf-takeaway-banner')).map(n => [n]) : [];
  // "show fully built" (presentReveal = 1e9, set when stepping to the prior
  // slide) only means something relative to *this* slide's step count — clamp
  // it now so the very next ArrowLeft steps the build back instead of just
  // counting down from a billion
  presentReveal = Math.min(presentReveal, presentSteps.length);
  applyPresentReveal();
  $('#present-counter').textContent = `${presentIdx + 1} / ${deck.slides.length}`;
  const notes = $('#present-notes');
  notes.hidden = !presentNotesOn;
  setMathContent(notes, slide.notes || '(no notes)');
}

/* hide build steps beyond presentReveal; redraw connectors for what's shown */
function applyPresentReveal(){
  if (!presentNode) return;
  presentSteps.forEach((grp, i) => grp.forEach(eln => eln.classList.toggle('lf-unrevealed', i >= presentReveal)));
  if (presentNode.dataset.conn)
    drawConnectors(presentNode, state.deck.slides[presentIdx], arrowColor(state.deck));
}

/* ================= deck check (readability + structure) ================= */

/* Scan the whole deck for things that read badly in front of a class — the
   same class of problems we otherwise catch by eye. Returns findings ordered
   later for display; each has a level ('warn' | 'info') and an optional slide
   index so the UI can offer a jump link. */
function deckCheck(deck){
  const out = [];
  const slides = deck.slides || [];

  // fact-check against the source text (only for slides unchanged since they were checked)
  slides.forEach((s, i) => {
    const g = s.ground;
    if (!g || g.status === 'ok' || g.fp !== groundFp(s)) return;
    const title = g.status === 'wrong' ? 'Contradicts the source'
      : g.status === 'unsupported' ? 'Not found in the source' : 'Partly supported by the source';
    out.push({ level: g.status === 'partly' ? 'info' : 'warn', slide: i, title,
      detail: (() => {
        const txt = g.issues && g.issues.length ? g.issues.join(' · ') : 'Compare this slide with the text';
        return txt + (g.pages && !/\bpp?\.\s*\d/.test(txt) ? ` (${g.pages})` : '');
      })() });
  });

  if (slides.length && slides[0].type !== 'title')
    out.push({ level: 'info', slide: 0, title: 'No title slide up front',
      detail: `The deck opens on a ${slides[0].type} slide — a title slide sets the scene.` });

  // sections should lead into at least two content slides (per the outline guide)
  for (let i = 0; i < slides.length; i++){
    if (slides[i].type !== 'section') continue;
    let c = 0;
    for (let j = i + 1; j < slides.length && slides[j].type !== 'section'; j++)
      if (slides[j].type === 'content') c++;
    const name = slides[i].headline || 'this section';
    if (c === 0)
      out.push({ level: 'warn', slide: i, title: 'Section with nothing after it',
        detail: `“${name}” is a divider with no content slides before the next section.` });
    else if (c === 1)
      out.push({ level: 'info', slide: i, title: 'Section has only one slide',
        detail: `Consider splitting “${name}” into 2+ slides so it breathes.` });
  }

  slides.forEach((s, idx) => {
    if (s.type !== 'content') return;
    const lay = effContentLayout(s);
    const L = contentLayout(s);
    const anns = s.annotations || [];

    // no picture placed (skip layouts that are meant to be text-only)
    if (!s.images.length && !['statement', 'quote', 'panels', 'table'].includes(lay))
      out.push({ level: 'warn', slide: idx, title: 'No image on the slide',
        detail: s.figure
          ? 'FIGURE is set but no picture is placed — open the Images panel and drop one in.'
          : 'This slide is text-only; a figure would make it land.' });

    // tables legitimately hold longer, denser text — skip the label-density
    // checks, but still run the headline / notes checks below
    if (lay !== 'table'){
      if (anns.length > 6)
        out.push({ level: 'info', slide: idx, title: `${anns.length} labels is a lot`,
          detail: 'Crowded slides are hard to follow — consider splitting into two.' });

      // longest label, estimated in lines at the annotated chip width
      const cpl = Math.max(8, Math.floor(370 / (18 * 0.56)));
      let longest = 0;
      for (const a of anns){
        const t = (a.full && a.full.trim()) ? a.full : (a.text || '');
        longest = Math.max(longest, Math.ceil(t.length / cpl));
      }
      if (longest >= 4)
        out.push({ level: 'warn', slide: idx, title: `A label runs ~${longest} lines`,
          detail: 'Long labels crowd the figure — use ✨ Trim or the ✂ cut tool to get to ~2 lines.' });
    }

    // headline that won't fit its box on one line
    if (L.headline && s.headline){
      const maxChars = L.headline.w / (L.headline.fs * 0.5);
      if (s.headline.length > maxChars * 1.08)
        out.push({ level: 'info', slide: idx, title: 'Headline may wrap',
          detail: `“${s.headline}” is long for its space — a tighter headline reads better.` });
    }

    if (!(s.notes && s.notes.trim()))
      out.push({ level: 'info', slide: idx, title: 'No speaker notes',
        detail: 'Add the sentence you’ll say — notes also carry into exports.' });
  });

  if (deck.fillIn) out.push(...fillChecks(deck));
  return out;
}

/* fill-in mode warnings (never errors): brackets that don't pair up, too many
   or too-long blanks, and drawings whose file hasn't been attached */
function fillChecks(deck){
  const out = [];
  const words = t => t.trim().split(/\s+/).filter(Boolean).length;
  deck.slides.forEach((s, idx) => {
    const scene = ['scene', 'profile'].includes(s.layout);
    const texts = [];
    (s.annotations || []).forEach(a => texts.push({ t: (a.full && a.full.trim()) ? a.full : (a.text || ''), label: true }));
    if (s.callout) texts.push({ t: s.callout });
    (s.texts || []).forEach(t => texts.push({ t: t.text || '' }));
    if (Array.isArray(s.table)) s.table.forEach(r => r.forEach(c => texts.push({ t: c || '' })));
    let blanks = 0;
    for (const { t, label } of texts){
      const opens = (t.match(/\[\[/g) || []).length, closes = (t.match(/\]\]/g) || []).length;
      const pairs = [...t.matchAll(FILL_RE)];
      if (opens !== closes || pairs.some(m => /\[\[/.test(m[1])))
        out.push({ level: 'warn', slide: idx, title: 'Brackets don’t pair up', detail: `“${t}”: every [[ needs a matching ]]. Until then it shows as typed.` });
      blanks += pairs.length;
      for (const m of pairs){
        const n = words(m[1]);
        if (n > 8) out.push({ level: 'warn', slide: idx, title: `A blank is ${n} words`, detail: `“${m[1]}”: keep blanks to 8 words or fewer so you can write them in under 10 seconds.` });
        else if (scene && label && n > 3) out.push({ level: 'warn', slide: idx, title: `A label blank is ${n} words`, detail: `“${m[1]}”: blanks on scene and profile labels work best at 3 words or fewer.` });
      }
    }
    if (blanks > 4) out.push({ level: 'warn', slide: idx, title: `${blanks} blanks on one slide`, detail: 'Aim for 1 to 3, never more than 4: students need printed anchors to follow along.' });
    for (const im of s.images || []) if (im.draw && im.drawFile && !im.src)
      out.push({ level: 'warn', slide: idx, title: 'Drawing file not attached', detail: `“${im.drawFile}” wasn't uploaded with the outline. Use 📎 Drawings in the fill-in bar to add it.` });
  });
  for (const w of deck.fillWarnings || []){
    const idx = deck.slides.findIndex(s => s.id === w.id);
    if (idx >= 0) out.push({ level: 'info', slide: idx, title: 'Blank removed', detail: w.msg });
  }
  return out;
}

/* ================= ✎ Fill-in mode =================
   One outline, matched versions: [[text]] is what the teacher writes on the
   board. Every version is drawn from the same slide layout — only the ink
   changes — so handwriting lands exactly where the tablet shows the words.
   Nothing here calls the AI. */

/* ---- board drawings (DRAW: lines) ---- */
const drawFiles = new Map();      // lower-case file name → { name, src, w, h }
let drawTarget = 'pending';       // 'pending' (next build) | 'deck' (the open deck)
const DRAW_FILE_RE = /\.(svg|png|jpe?g|gif|webp)$/i;
function drawBase(name){ return String(name || '').trim().split(/[\\/]/).pop().toLowerCase(); }

function readDrawFile(f){
  return new Promise(resolve => {
    const fr = new FileReader();
    fr.onload = () => {
      const src = fr.result;
      const img = new Image();
      const done = (w, h) => resolve({ name: f.name, src, w: w || 800, h: h || 600 });
      img.onload = () => done(img.naturalWidth, img.naturalHeight);
      img.onerror = () => done(800, 600);
      img.src = src;
    };
    fr.onerror = () => resolve(null);
    fr.readAsDataURL(f);
  });
}
async function addDrawFiles(files){
  const got = [];
  for (const f of files){
    const r = await readDrawFile(f);
    if (r){ drawFiles.set(drawBase(r.name), r); got.push(r.name); }
  }
  return got;
}
function drawImageFor(slide, spec){
  spec = String(spec || '').trim();
  const isFile = DRAW_FILE_RE.test(spec);
  const rec = isFile ? drawFiles.get(drawBase(spec)) : null;
  const box = defaultImagePlacement(slide, rec ? rec.w : 800, rec ? rec.h : 600);
  return { id: uid(), src: rec ? rec.src : '', draw: true,
    drawFile: isFile ? spec.split(/[\\/]/).pop() : '', drawText: isFile ? '' : spec,
    desc: isFile ? `Diagram drawn in class: ${slide.headline || 'see slide'}` : spec, ...box };
}
/* give each DRAW: slide its drawing, and fill in files attached since */
function applyDraws(deck){
  let added = 0, attached = 0;
  for (const s of deck.slides){
    const have = (s.images || []).filter(im => im.draw);
    if (s.draw && !have.length){ s.images.push(drawImageFor(s, s.draw)); added++; continue; }
    for (const im of have){
      const rec = im.drawFile && drawFiles.get(drawBase(im.drawFile));
      if (rec && im.src !== rec.src){ im.src = rec.src; attached++; }
    }
  }
  return { added, attached };
}
function missingDraws(deck){
  const out = [];
  for (const s of deck.slides) for (const im of s.images || []) if (im.draw && im.drawFile && !im.src) out.push(im.drawFile);
  return out;
}
function updateDrawCount(){
  const n = drawFiles.size;
  const txt = n ? `${n} drawing${n === 1 ? '' : 's'} attached` : '';
  ['#outline-draws-n', '#paste-draws-n'].forEach(id => { const e = $(id); if (e) e.textContent = txt; });
}
function pickDrawFiles(target){
  drawTarget = target;
  const inp = $('#file-draws');
  inp.value = '';
  inp.click();
}
async function onDrawFilesPicked(files){
  const got = await addDrawFiles(Array.from(files || []));
  updateDrawCount();
  if (drawTarget === 'deck' && state.deck){
    checkpoint();
    const { added, attached } = applyDraws(state.deck);
    refreshAll();
    const miss = missingDraws(state.deck);
    toast(`${attached + added ? `Attached ${attached + added} drawing${attached + added === 1 ? '' : 's'}` : 'No DRAW line in this deck matches those file names'}`
      + (miss.length ? `. Still missing: ${miss.join(', ')}` : ''), 8000);
  } else if (got.length) toast(`${got.length} drawing${got.length === 1 ? '' : 's'} ready: ${got.join(', ')}`, 5000);
}

/* ---- the editor's fill-in bar ---- */
function updateFillUI(){
  const d = state.deck;
  const on = !!(d && d.fillIn);
  const bar = $('#fill-bar'); if (bar) bar.hidden = !on;
  const ex = $('#export-fill'); if (ex) ex.hidden = !on;
  if (!on) return;
  $('#fill-view').value = editorFillView;
  $('#fill-proj').value = d.projectorTheme || 'light';
  $('#fill-pres').value = d.presenterStyle || 'normal';
}

/* ---- exports ---- */
function fillWrites(s){
  const out = [];
  const scan = t => { if (typeof t === 'string') for (const m of t.matchAll(FILL_RE)) out.push(stripFill(m[1]).trim()); };
  (s.annotations || []).forEach(a => scan((a.full && a.full.trim()) ? a.full : a.text));
  scan(s.callout);
  (s.texts || []).forEach(t => scan(t.text));
  if (Array.isArray(s.table)) s.table.forEach(r => r.forEach(scan));
  return out.filter(Boolean);
}

/* presenter deck: iPad portrait, one slide a page, what to write + notes under it */
async function buildPresenterPDF(deck, { onProgress } = {}){
  await loadScript(JSPDF_URL);
  const { jsPDF } = window.jspdf;
  const PW = 768, PH = 1024, M = 28, SW = PW - 2 * M, SH = Math.round(SW * 9 / 16);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: [PW, PH], compress: true });
  doc.setProperties({ title: pdfSafe((deck.title || 'Lecture') + ' (presenter)'), creator: 'LectureFlow' });
  const n = deck.slides.length;
  for (let i = 0; i < n; i++){
    const s = deck.slides[i];
    onProgress && onProgress(i + 1, n);
    if (i) doc.addPage([PW, PH], 'portrait');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(110, 120, 130);
    doc.text(pdfSafe(deck.title || ''), M, 22, { maxWidth: SW - 120 });
    doc.setFont('helvetica', 'bold'); doc.setTextColor(30, 40, 50);
    doc.text(`Slide ${i + 1} / ${n}`, PW - M, 22, { align: 'right' });
    doc.addImage(await slideJPEG(s, deck, i, n), 'JPEG', M, 34, SW, SH, undefined, 'FAST');
    doc.setDrawColor(200, 206, 212); doc.setLineWidth(0.6); doc.rect(M, 34, SW, SH);
    let y = 34 + SH + 30;
    const page = (cont) => {
      doc.addPage([PW, PH], 'portrait');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(30, 40, 50);
      doc.text(pdfSafe(`Slide ${i + 1} / ${n}: ${cont}`), M, 30);
      return 56;
    };
    const writes = fillWrites(s);
    if (writes.length){
      doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(138, 93, 0);
      doc.text('Write on the board', M, y); y += 20;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(15);
      for (const [k, w] of writes.entries()){
        for (const line of doc.splitTextToSize(pdfSafe(`${k + 1}. ${w}`), SW)){
          if (y > PH - M){ y = page('write on the board, continued'); doc.setFont('helvetica', 'normal'); doc.setFontSize(15); doc.setTextColor(138, 93, 0); }
          doc.text(line, M, y); y += 20;
        }
      }
      y += 10;
    }
    if ((s.images || []).some(im => im.draw)){
      const d = s.images.find(im => im.draw);
      doc.setFont('helvetica', 'italic'); doc.setFontSize(13); doc.setTextColor(138, 93, 0);
      for (const line of doc.splitTextToSize(pdfSafe('Draw: ' + (d.drawText || 'the diagram shown above')), SW)){
        doc.text(line, M, y); y += 18;
      }
      y += 8;
    }
    const notes = stripFill(stripPointDetails(s.notes || '')).trim();
    if (notes){
      doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(30, 40, 50);
      doc.text('Notes', M, y); y += 20;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(14); doc.setTextColor(40, 50, 60);
      for (const line of doc.splitTextToSize(pdfSafe(notes), SW)){
        if (y > PH - M){ y = page('notes, continued'); doc.setFont('helvetica', 'normal'); doc.setFontSize(14); doc.setTextColor(40, 50, 60); }
        doc.text(line, M, y); y += 19;
      }
    }
    try { doc.outline.add(null, pdfBookmarkLabel(s, i), { pageNumber: doc.getNumberOfPages() - 0 }); } catch (e){}
  }
  return doc.output('blob');
}

/* guided notes: the projector slides, three a page, ruled lines beside each */
async function buildGuidedNotesPDF(deck, { onProgress } = {}){
  await loadScript(JSPDF_URL);
  const { jsPDF } = window.jspdf;
  const PW = 612, PH = 792, M = 36, IW = 300, IH = Math.round(IW * 9 / 16), SLOT = 232, TOP = 70;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter', compress: true });
  doc.setProperties({ title: pdfSafe((deck.title || 'Lecture') + ': guided notes'), subject: 'Guided notes', creator: 'LectureFlow' });
  try { doc.setLanguage('en-US'); } catch (e){}
  const n = deck.slides.length;
  for (let i = 0; i < n; i++){
    const k = i % 3;
    if (k === 0){
      if (i) doc.addPage('letter', 'portrait');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(25, 35, 45);
      doc.text(pdfSafe(deck.title || 'Lecture'), M, 40, { maxWidth: 360 });
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(90, 100, 110);
      doc.text('Name ______________________', PW - M, 40, { align: 'right' });
      doc.text(`Page ${Math.floor(i / 3) + 1} of ${Math.ceil(n / 3)}`, PW - M, PH - 20, { align: 'right' });
    }
    const s = deck.slides[i];
    onProgress && onProgress(i + 1, n);
    const y0 = TOP + k * SLOT;
    doc.addImage(await slideJPEG(s, deck, i, n), 'JPEG', M, y0, IW, IH, undefined, 'FAST');
    doc.setDrawColor(190, 198, 206); doc.setLineWidth(0.6); doc.rect(M, y0, IW, IH);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(90, 100, 110);
    doc.text(`Slide ${i + 1}`, M, y0 + IH + 14);
    doc.setDrawColor(175, 184, 192); doc.setLineWidth(0.5);
    for (let ly = y0 + 18; ly <= y0 + SLOT - 22; ly += 24) doc.line(M + IW + 18, ly, PW - M, ly);
    const txt = pdfSafe(slidePlainText(s, deck));
    if (txt){
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
      doc.text(doc.splitTextToSize(txt, IW - 20), M + 10, y0 + 16, { renderingMode: 'invisible' });
    }
  }
  return doc.output('blob');
}

const FILL_EXPORTS = {
  projPptx: { label: 'projector deck (.pptx)', file: d => `${safeName(d.title)} - projector.pptx`,
    build: async d => exportPPTX({ deck: fillVariant(d, 'projector'), asBlob: true }) },
  projPdf:  { label: 'projector deck (PDF)', file: d => `${safeName(d.title)} - projector.pdf`,
    build: async (d, p) => buildSlidesPDF(fillVariant(d, 'projector'), { onProgress: p }) },
  pres:     { label: 'presenter deck (iPad PDF)', file: d => `${safeName(d.title)} - presenter (iPad).pdf`,
    build: async (d, p) => buildPresenterPDF(fillVariant(d, 'presenter'), { onProgress: p }) },
  guided:   { label: 'guided-notes handout (PDF)', file: d => `${safeName(d.title)} - guided notes.pdf`,
    build: async (d, p) => buildGuidedNotesPDF(fillVariant(d, 'projector'), { onProgress: p }) },
  full:     { label: 'full-text deck (PDF)', file: d => `${safeName(d.title)} - full text.pdf`,
    build: async (d, p) => buildSlidesPDF(fillVariant(d, 'full'), { onProgress: p }) },
};
async function fillPrep(){
  if (!guardDeck()) return false;
  await ensureEmbedded(state.deck);
  if (deckHasMath(state.deck)) await ensureKatex().catch(() => {});
  return true;
}
async function exportFill(key){
  if (!(await fillPrep())) return;
  const x = FILL_EXPORTS[key];
  toast(`Building the ${x.label}…`, 60000);
  try {
    const blob = await x.build(state.deck, (k, n) => toast(`Building the ${x.label}… slide ${k} of ${n}`, 60000));
    downloadBlob(x.file(state.deck), blob);
    const miss = missingDraws(state.deck);
    toast(`Downloaded the ${x.label}` + (miss.length ? `. Drawing still missing: ${miss.join(', ')}` : ''), 7000);
  } catch (e){ toast(`Could not build the ${x.label} (${e.message || 'error'})`, 9000); }
}
async function exportFillAll(){
  if (!(await fillPrep())) return;
  try {
    if (!window.JSZip) await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
    const zip = new window.JSZip();
    for (const [key, x] of Object.entries(FILL_EXPORTS)){
      toast(`Building the ${x.label}…`, 60000);
      zip.file(x.file(state.deck), await x.build(state.deck, (k, n) => toast(`Building the ${x.label}… slide ${k} of ${n}`, 60000)));
    }
    downloadBlob(`${safeName(state.deck.title)} - fill-in versions.zip`, await zip.generateAsync({ type: 'blob' }));
    toast('Downloaded all five: projector .pptx and PDF, presenter (iPad), guided notes, full text', 8000);
  } catch (e){ toast('Could not build the fill-in versions (' + (e.message || 'error') + ')', 9000); }
}

/* ---------- image description (alt text) editor ---------- */
let _altImg = null, _altSlide = null;
function openAltModal(){
  const s = cur();
  if (!s || !state.sel || !state.sel.startsWith('img:')) return;
  const im = s.images.find(x => ('img:' + x.id) === state.sel);
  if (!im) return;
  _altImg = im; _altSlide = s;
  const prev = $('#alt-preview');
  prev.innerHTML = '';
  const img = document.createElement('img');
  img.src = (im.cutout && im.cutSrc) ? im.cutSrc : im.src;
  prev.appendChild(img);
  const ta = $('#alt-text');
  // seed the box with the current effective alt so the fallback is visible & editable
  ta.value = (im.desc && im.desc.trim()) ? im.desc : (im.decorative ? '' : imgAlt(s, im));
  $('#alt-decorative').checked = !!im.decorative;
  ta.disabled = !!im.decorative;
  $('#alt-status').hidden = true;
  $('#alt-modal').showModal();
  if (!im.decorative) ta.focus();
}
const ALT_SYS = `You write concise, factual alt text for images in a university lecture deck. Return ONE sentence (max ~25 words) describing what is visibly in the image so a student using a screen reader gets the same information as one who can see it. Be specific — name the species, action, and setting when known. Do NOT begin with "image of", "photo of", "a picture of". Return only the sentence, no quotes or preamble.`;

/* accurate alt text by actually looking at the image (Claude vision). The image
   is downscaled first so the call is fast and cheap. */
async function anthropicVisionAlt(dataUrl, context){
  const key = settings.anthropicKey;
  if (!key) throw new Error('no key');
  let small = dataUrl;
  try { small = await shrinkImage(dataUrl, 768, 0.8); } catch (e) { /* use original */ }
  const m = small.match(/^data:(image\/(?:jpeg|png|gif|webp));base64,(.+)$/i);
  if (!m) throw new Error('unsupported image');
  const res = await apiFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key,
      'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: 'claude-haiku-4-5', max_tokens: 120, system: ALT_SYS,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: m[1].toLowerCase(), data: m[2] } },
        { type: 'text', text: 'Write alt text for this lecture image.' + (context ? '\nContext: ' + context : '') },
      ] }] }),
  });
  if (!res.ok) throw new Error('API ' + res.status);
  const j = await res.json();
  return (j.content || []).filter(b => b.type === 'text').map(b => b.text).join(' ').replace(/^["']|["']$/g, '').trim();
}
async function altGenerate(){
  if (!_altImg || !_altSlide) return;
  if (!settings.anthropicKey){ altStatus('Add your Anthropic API key in Settings to use Suggest', true); return; }
  const s = _altSlide, im = _altImg;
  const ctx = [
    s.figure ? 'Intended figure: ' + s.figure : '',
    s.headline ? 'Slide headline: ' + s.headline : '',
    (im.attr && im.attr.title) ? 'Source title: ' + im.attr.title : '',
    (s.annotations || []).length ? 'Slide labels: ' + s.annotations.map(a => a.text).filter(Boolean).join('; ') : '',
  ].filter(Boolean).join('\n');
  altStatus('Drafting a description…');
  try {
    const out = await anthropicMessage({ system: ALT_SYS, user: ctx || 'A lecture image.', maxTokens: 120 });
    $('#alt-text').value = out.replace(/^["']|["']$/g, '').trim();
    altStatus('Drafted — review and edit, then Save', false);
  } catch (e){ altStatus('Could not draft — ' + (e.message || 'try again'), true); }
}
function altStatus(msg, err){ const st = $('#alt-status'); st.hidden = !msg; st.textContent = msg || ''; st.classList.toggle('err', !!err); }
function altSave(){
  if (!_altImg) return;
  checkpoint();
  _altImg.decorative = $('#alt-decorative').checked;
  _altImg.desc = _altImg.decorative ? '' : $('#alt-text').value.trim();
  _altImg.descAI = false;                 // hand-written — protect it from auto re-describe
  _altImg.altFor = imgFingerprint(_altImg);
  save();
  refreshRailThumb(state.cur);
  $('#alt-modal').close();
  toast(_altImg.decorative ? 'Marked decorative' : 'Description saved');
}

function openDeckCheck(){
  if (!guardDeck()) return;
  const vb = $('#check-verify');
  vb.hidden = !state.deck.source;
  if (state.deck.source) vb.textContent = state.deck.source.checkedAt ? '📖 Re-check facts against the source' : '📖 Check facts against the source';
  const findings = deckCheck(state.deck);
  const list = $('#check-list');
  const sum = $('#check-summary');
  list.innerHTML = '';
  if (!findings.length){
    sum.textContent = '✓ Looks clean — nothing flagged. Ready to present.';
    sum.className = 'check-summary ok';
  } else {
    const warns = findings.filter(f => f.level === 'warn').length;
    sum.textContent = `${findings.length} thing${findings.length === 1 ? '' : 's'} to look at`
      + (warns ? ` · ${warns} worth fixing` : '');
    sum.className = 'check-summary';
    findings.sort((a, b) =>
      a.level === b.level ? ((a.slide ?? -1) - (b.slide ?? -1)) : (a.level === 'warn' ? -1 : 1));
    for (const f of findings){
      const row = el('button', 'check-row ' + f.level);
      row.type = 'button';
      row.appendChild(el('span', 'check-badge', '', f.slide != null ? String(f.slide + 1) : '•'));
      const txt = el('div', 'check-txt');
      txt.appendChild(el('div', 'check-row-title', '', f.title));
      txt.appendChild(el('div', 'check-row-detail', '', f.detail));
      row.appendChild(txt);
      if (f.slide != null)
        row.addEventListener('click', () => { selectSlide(f.slide); $('#check-modal').close(); });
      list.appendChild(row);
    }
  }
  $('#check-modal').showModal();
}

/* ================= screens & UI wiring ================= */

function showScreen(which){
  $('#screen-home').hidden = which !== 'home';
  $('#screen-outline').hidden = which !== 'outline';
  $('#screen-editor').hidden = which !== 'editor';
  $('#screen-course').hidden = which !== 'course';
  document.body.dataset.screen = which;
  updateCourseBackBtn();
  // editor-only topbar controls
  const editorOnly = ['#deck-title', '#btn-undo', '#btn-redo', '#btn-outline', '#btn-present'];
  editorOnly.forEach(s => { const n = $(s); if (n) n.style.display = which === 'editor' ? '' : 'none'; });
  const exp = $('#btn-export').closest('.dropdown');
  if (exp) exp.style.display = which === 'editor' ? '' : 'none';
  if (which === 'editor') fitCanvas();
  if (which === 'home'){
    // make sure the deck we're leaving is fully persisted before its card
    // (and any others) are loaded from storage for the home grid
    save.flush();
    renderHome();
  }
}

/* ================= 🗓 Course planner =================
   Chat with Claude to plan a semester from the course textbook: it sees the
   book's chapters and the pages relevant to each message, and keeps a plan of
   lectures (week, day, title, textbook pages, objectives, notes). Each lecture
   then builds with one click through the normal lecture planner, grounded in
   its pages, and the deck stays linked to the course. */

const LS_COURSES = 'lectureflow.courses';
let courseCur = null, courseBusy = false, pendingCourseLink = null;

function loadCourses(){ try { return JSON.parse(localStorage.getItem(LS_COURSES) || '[]'); } catch (e){ return []; } }
function saveCourses(list){ localStorage.setItem(LS_COURSES, JSON.stringify(list)); }
function getCourse(id){ return loadCourses().find(c => c.id === id) || null; }
function putCourse(c){
  c.updatedAt = Date.now();
  if (c.chat.length > 80) c.chat = c.chat.slice(-80);
  const list = loadCourses().filter(x => x.id !== c.id);
  list.unshift(c);
  saveCourses(list);
  if (typeof backupDir !== 'undefined' && backupDir) { try { backupFlushLibrary(); } catch (e){} }
}
function newCourse(){
  return { id: uid(), title: '', book: '', meetings: '', objectives: '', lectures: [], chat: [], createdAt: Date.now(), updatedAt: Date.now() };
}
/* "45-62", "pp. 45–62", "45" → { from, to } */
function parsePages(s){
  const m = String(s || '').match(/(\d+)\s*(?:[-–—]|to)\s*(\d+)/) || String(s || '').match(/(\d+)/);
  if (!m) return null;
  const from = +m[1], to = +(m[2] || m[1]);
  return to >= from ? { from, to } : null;
}

const COURSE_SYS = `You help a university biology teacher plan a semester course in LectureFlow, an app that builds image-first lecture decks. You chat with the teacher and keep the COURSE PLAN up to date: a list of class meetings, each with its textbook pages and learning objectives. Later, each lecture is built into a full slide deck from exactly its textbook pages, so the pages and objectives you choose matter.

You receive: the course details, the textbook's chapter list with page numbers (printed page numbers, as in the book), the current plan, the recent conversation, and sometimes TEXTBOOK PAGES relevant to the teacher's message.

Good plans:
- Follow the teacher's schedule (weeks, meeting days, holidays, exams) and their priorities. Ask about anything important you don't know (how many weeks, which days, which chapters, exams) before producing a full plan; a short question is better than a wrong plan.
- One lecture covers roughly 8-25 textbook pages; split long chapters across lectures and say which pages each covers. Never give a page range outside the book.
- 3-5 objectives per lecture, each measurable ("Explain…", "Compare…", "Calculate…"), drawn from those pages.
- Notes say what to emphasise, links to the previous/next lecture, and good examples or case studies from the pages.
- Exams, reviews and no-class days are entries too (kind "exam", "review" or "break"), without pages.

Reply with ONLY a JSON object, no code fences:
{"reply": "<what you say to the teacher: answer, questions, or a short summary of what you changed>",
 "course": {"title": "...", "meetings": "...", "objectives": "..."},
 "plan": [ {"week": 1, "day": "Mon", "kind": "lecture", "title": "...", "pages": "45-62", "objectives": ["...", "..."], "notes": "..."} ],
 "edits": [ {"n": 3, "title": "...", "pages": "...", "objectives": [...], "notes": "...", "week": 2, "day": "Wed", "kind": "lecture"} ],
 "delete": [5, 6]}
All keys except "reply" are optional:
- "course": only the fields that change ("meetings" is the schedule in words, e.g. "14 weeks, Mon/Wed/Fri"; "objectives" are the course-level objectives).
- "plan": the COMPLETE new plan, in order. Use it to create the plan or restructure it.
- "edits": small changes to entries by their number in the current plan (only the fields that change).
- "delete": numbers of entries to remove.
Use "plan" OR "edits"/"delete" in one reply, not both. Keep "reply" conversational and brief; the plan itself is shown next to the chat, so don't repeat it in the reply.`;

function courseBookMeta(c){ return (bookMeta || []).find(b => b.book === c.book) || null; }

async function courseBookOutline(c){
  await loadBooks();
  const meta = courseBookMeta(c);
  if (!meta) return '';
  const first = printedPage(meta, 1), last = printedPage(meta, meta.pages);
  const lines = [`TEXTBOOK: ${meta.book} (pages ${first}–${last})`];
  if ((meta.chapters || []).length){
    lines.push('CHAPTERS:');
    meta.chapters.forEach(ch => lines.push(`- ${ch.title}: pp. ${printedPage(meta, ch.start)}–${printedPage(meta, ch.end)}`));
  } else {
    // no chapters detected: show how each stretch of pages starts, so Claude can still find its way
    const texts = await bookText(meta.book);
    if (texts){
      lines.push('NO CHAPTER LIST WAS DETECTED. HOW EVERY 10TH PAGE STARTS:');
      for (let p = 1; p <= texts.length; p += 10){
        const t = (texts[p - 1] || '').replace(/\s+/g, ' ').trim().slice(0, 110);
        if (t) lines.push(`- p. ${printedPage(meta, p)}: ${t}`);
      }
    }
  }
  return lines.join('\n');
}

function coursePlanText(c){
  if (!c.lectures.length) return 'CURRENT PLAN: (empty)';
  return 'CURRENT PLAN:\n' + c.lectures.map((l, i) =>
    `${i + 1}. Week ${l.week || '?'} ${l.day || ''} · ${l.kind || 'lecture'} · ${l.title}${l.pages ? ' · pp. ' + l.pages : ''}${l.deckId ? ' · (deck built)' : ''}`
    + (l.objectives && l.objectives.length ? '\n   Objectives: ' + l.objectives.join(' | ') : '')
    + (l.notes ? '\n   Notes: ' + l.notes : '')).join('\n');
}

function courseNormLecture(x, old){
  const l = old ? { ...old } : { id: uid(), deckId: null };
  if (x.week !== undefined) l.week = +x.week || l.week || null;
  if (x.day !== undefined) l.day = String(x.day || '').trim();
  if (x.kind !== undefined) l.kind = ['lecture', 'exam', 'review', 'break'].includes(x.kind) ? x.kind : 'lecture';
  if (x.title !== undefined) l.title = deEmDash(String(x.title || '').trim());
  if (x.pages !== undefined) l.pages = String(x.pages || '').replace(/^pp?\.\s*/i, '').trim();
  if (Array.isArray(x.objectives)) l.objectives = x.objectives.map(o => deEmDash(String(o).trim())).filter(Boolean);
  if (x.notes !== undefined) l.notes = deEmDash(String(x.notes || '').trim());
  if (!l.kind) l.kind = 'lecture';
  if (!l.objectives) l.objectives = [];
  return l;
}

function courseApply(c, res){
  if (res.course && typeof res.course === 'object'){
    for (const k of ['title', 'meetings', 'objectives']) if (typeof res.course[k] === 'string') c[k] = res.course[k].trim();
  }
  let changed = false;
  if (Array.isArray(res.plan) && res.plan.length){
    // keep built decks attached to the lectures they belong to (matched by title, then position)
    const old = c.lectures.slice();
    const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    c.lectures = res.plan.map((x, i) => {
      const prev = old.find(o => o.deckId && norm(o.title) === norm(x.title));
      const l = courseNormLecture(x, null);
      if (prev){ l.id = prev.id; l.deckId = prev.deckId; old.splice(old.indexOf(prev), 1); }
      return l;
    });
    // a built deck whose lecture vanished stays reachable: keep it at the end, marked
    for (const o of old) if (o.deckId) c.lectures.push({ ...o, notes: (o.notes ? o.notes + ' ' : '') + '(no longer in the plan)' });
    changed = true;
  } else {
    for (const e of Array.isArray(res.edits) ? res.edits : []){
      const l = c.lectures[(e.n | 0) - 1];
      if (l){ c.lectures[(e.n | 0) - 1] = courseNormLecture(e, l); changed = true; }
    }
    const del = new Set((Array.isArray(res.delete) ? res.delete : []).map(n => n | 0));
    if (del.size){ c.lectures = c.lectures.filter((l, i) => !del.has(i + 1)); changed = true; }
  }
  // keep the plan in calendar order (stable, so same-day entries keep their order)
  const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const dayIx = d => { const k = DAYS.indexOf(String(d || '').toLowerCase().slice(0, 3)); return k < 0 ? 9 : k; };
  c.lectures = c.lectures.map((l, i) => ({ l, i }))
    .sort((a, b) => ((a.l.week || 999) - (b.l.week || 999)) || (dayIx(a.l.day) - dayIx(b.l.day)) || (a.i - b.i))
    .map(x => x.l);
  return changed;
}

/* ---- screen ---- */
async function openCourseScreen(id){
  const list = loadCourses();
  courseCur = (id && list.find(c => c.id === id)) || list[0] || null;
  if (!courseCur){ courseCur = newCourse(); putCourse(courseCur); }
  showScreen('course');
  await loadBooks();
  renderCourse();
}
function renderCourseSelect(){
  const sel = $('#course-select');
  sel.innerHTML = '';
  for (const c of loadCourses()) sel.appendChild(new Option(c.title || 'Untitled course', c.id));
  sel.appendChild(new Option('＋ New course', '__new'));
  sel.value = courseCur.id;
}
function renderCourseBooks(){
  const sel = $('#course-book');
  sel.innerHTML = '';
  sel.appendChild(new Option('No textbook (general knowledge)', ''));
  for (const b of bookMeta || []) if (b.hasText) sel.appendChild(new Option(b.book, b.book));
  sel.appendChild(new Option('＋ Add a textbook PDF…', '__add'));
  sel.value = courseCur.book && (bookMeta || []).some(b => b.book === courseCur.book) ? courseCur.book : '';
}
function renderCourse(){
  const c = courseCur;
  renderCourseSelect();
  renderCourseBooks();
  $('#course-title').value = c.title || '';
  $('#course-meetings').value = c.meetings || '';
  $('#course-objectives').value = c.objectives || '';
  renderCourseChat();
  renderCoursePlan();
}
function renderCourseChat(){
  const box = $('#course-chat');
  box.innerHTML = '';
  const c = courseCur;
  if (!c.chat.length){
    const hello = el('div', 'cc-msg cc-claude');
    hello.textContent = (c.book
      ? `I can see “${c.book}”. `
      : 'Pick your textbook above first (or add the PDF), so every lecture is built from its pages. ')
      + 'Tell me about the course: how many weeks, which days you meet, which chapters to cover, exams and breaks, and what matters most to you. I\'ll draft the semester plan on the right, and we can reshape it together before you build each lecture.';
    box.appendChild(hello);
    const chips = el('div', 'cc-chips');
    for (const t of ['14 weeks, Mon/Wed/Fri, 2 midterms and a final. Cover the whole book, one chapter per week.',
                     'Suggest a plan, then ask me what to change.',
                     'Which chapters are the most important for an upper-level class?']){
      const b = el('button', 'cc-chip'); b.type = 'button'; b.textContent = t;
      b.addEventListener('click', () => { $('#course-input').value = t; $('#course-input').focus(); });
      chips.appendChild(b);
    }
    box.appendChild(chips);
  }
  for (const m of c.chat){
    const d = el('div', 'cc-msg ' + (m.role === 'user' ? 'cc-user' : 'cc-claude') + (m.err ? ' cc-err' : ''));
    d.textContent = m.text;
    box.appendChild(d);
  }
  if (courseBusy){ const d = el('div', 'cc-msg cc-claude cc-busy'); d.textContent = 'Claude is thinking…'; box.appendChild(d); }
  box.scrollTop = box.scrollHeight;
}
function renderCoursePlan(){
  const c = courseCur;
  const wrap = $('#course-plan');
  wrap.innerHTML = '';
  const n = c.lectures.filter(l => l.kind === 'lecture').length, built = c.lectures.filter(l => l.deckId).length;
  $('#course-plan-sum').textContent = c.lectures.length ? `${n} lecture${n === 1 ? '' : 's'} · ${built} built` : '';
  if (!c.lectures.length){
    wrap.appendChild(Object.assign(el('p', 'muted cp-empty'), { textContent: 'The plan appears here as you and Claude work it out.' }));
    return;
  }
  let week = null;
  c.lectures.forEach((l, i) => {
    if (l.week !== week){
      week = l.week;
      wrap.appendChild(Object.assign(el('h3', 'cp-week'), { textContent: week ? `Week ${week}` : 'Unscheduled' }));
    }
    const row = el('div', 'cp-row cp-' + (l.kind || 'lecture') + (l.deckId ? ' cp-built' : ''));
    const head = el('div', 'cp-head');
    head.appendChild(Object.assign(el('span', 'cp-num'), { textContent: `${i + 1}` }));
    head.appendChild(Object.assign(el('span', 'cp-day'), { textContent: l.day || '' }));
    const title = Object.assign(el('input', 'cp-title'), { value: l.title || '', title: 'Lecture title' });
    title.addEventListener('change', () => { l.title = title.value.trim(); putCourse(c); });
    head.appendChild(title);
    if (l.kind === 'lecture'){
      const pages = Object.assign(el('input', 'cp-pages'), { value: l.pages || '', placeholder: 'pages', title: 'Textbook pages, e.g. 45-62' });
      pages.addEventListener('change', () => { l.pages = pages.value.replace(/^pp?\.\s*/i, '').trim(); putCourse(c); });
      head.appendChild(Object.assign(el('span', 'cp-pp'), { textContent: 'pp.' }));
      head.appendChild(pages);
      const btn = el('button', 'btn small ' + (l.deckId ? '' : 'primary'));
      btn.type = 'button';
      btn.textContent = l.deckId ? 'Open' : 'Build ▸';
      btn.title = l.deckId ? 'Open this lecture\'s deck' : 'Plan and build this lecture from its pages and objectives (you review the plan before anything is built)';
      btn.addEventListener('click', () => l.deckId ? courseOpenDeck(l) : courseBuildLecture(l));
      if (!l.deckId){
        btn.textContent = 'Build ▸';
        btn.title = 'Plan and build this lecture here with your API key (you review the plan before anything is built)';
        const cp = el('button', 'btn small ghost'); cp.type = 'button'; cp.textContent = '📋 Prompt';
        cp.title = 'Copy a ready-made request for this lecture to paste into Claude.ai (covered by your Claude plan)';
        cp.addEventListener('click', () => copyText(lecturePrompt(c, l), 'The request for this lecture'));
        const ps = el('button', 'btn small ghost'); ps.type = 'button'; ps.textContent = '⤵ Paste';
        ps.title = 'Paste the outline Claude.ai wrote for this lecture and build it here (no API calls)';
        ps.addEventListener('click', () => openPasteModal({ kind: 'lecture', lectureId: l.id }));
        head.appendChild(cp); head.appendChild(ps);
      }
      head.appendChild(btn);
    } else head.appendChild(Object.assign(el('span', 'cp-kind'), { textContent: l.kind }));
    row.appendChild(head);
    if (l.objectives && l.objectives.length){
      const ul = el('ul', 'cp-obj');
      l.objectives.forEach(o => ul.appendChild(Object.assign(el('li'), { textContent: o })));
      row.appendChild(ul);
    }
    if (l.notes) row.appendChild(Object.assign(el('p', 'cp-notes'), { textContent: l.notes }));
    wrap.appendChild(row);
  });
}

async function courseSend(){
  const input = $('#course-input');
  const text = input.value.trim();
  if (!text || courseBusy) return;
  if (!settings.anthropicKey){ toast('Add your Anthropic API key in Settings (⚙) to plan with Claude'); return; }
  const c = courseCur;
  c.chat.push({ role: 'user', text });
  input.value = '';
  courseBusy = true;
  $('#course-send').disabled = true;
  renderCourseChat();
  try {
    const outline = await courseBookOutline(c);
    // the pages that best match this message (and the lecture it names, if any)
    let src = null;
    const meta = courseBookMeta(c);
    if (meta){
      const named = [...text.matchAll(/\b(?:lecture|class|#)\s*(\d+)/gi)].map(m => c.lectures[+m[1] - 1]).filter(Boolean);
      const words = [text, ...named.map(l => l.title + ' ' + (l.objectives || []).join(' '))].join(' ');
      src = await askSource({ source: { book: meta.book, from: printedPage(meta, 1), to: printedPage(meta, meta.pages) } }, words, []);
    }
    const hist = c.chat.slice(-17, -1).map(m => `${m.role === 'user' ? 'Teacher' : 'You'}: ${m.text}`).join('\n');
    const user = [
      `COURSE: ${c.title || '(untitled)'}${c.meetings ? '\nSCHEDULE: ' + c.meetings : ''}${c.objectives ? '\nCOURSE OBJECTIVES: ' + c.objectives : ''}`,
      outline || 'TEXTBOOK: none chosen yet (plan from general knowledge, and suggest the teacher pick one).',
      coursePlanText(c),
      src ? `TEXTBOOK PAGES (${src.label}):\n${src.text}` : '',
      hist ? 'CONVERSATION SO FAR:\n' + hist : '',
      'TEACHER: ' + text,
    ].filter(Boolean).join('\n\n');
    const raw = await anthropicMessage({ system: COURSE_SYS, user, maxTokens: 12000 });
    let res;
    try {
      const t = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
      res = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    } catch (e){ res = { reply: raw.trim() }; }   // plain-text answer: show it as is
    if (courseCur !== c){ return; }
    const changed = courseApply(c, res);
    c.chat.push({ role: 'claude', text: String(res.reply || (changed ? 'Updated the plan.' : '')).trim() || 'Done.' });
  } catch (e){
    c.chat.push({ role: 'claude', text: 'Something went wrong (' + (e.message || 'error') + '). Try again.', err: true });
  } finally {
    courseBusy = false;
    $('#course-send').disabled = false;
    putCourse(c);
    if (courseCur === c){ renderCourse(); input.focus(); }
  }
}

/* ---- building a lecture: the normal planner, pre-filled and started ---- */
async function courseBuildLecture(l){
  const c = courseCur;
  if (!settings.anthropicKey){ toast('Add your Anthropic API key in Settings (⚙) first'); return; }
  const i = c.lectures.indexOf(l);
  const prev = c.lectures.slice(0, i).reverse().find(x => x.kind === 'lecture');
  const next = c.lectures.slice(i + 1).find(x => x.kind === 'lecture');
  await openPlanModal();
  pendingCourseLink = { courseId: c.id, lectureId: l.id };
  $('#plan-topic').value = l.title || '';
  if (c.title) $('#plan-course').value = c.title;
  $('#plan-objectives').value = (l.objectives || []).join('\n');
  if ((l.objectives || []).length) $('#plan-n').value = String(clamp(l.objectives.length, 3, 5));
  $('#plan-course-obj').value = c.objectives || '';
  $('#plan-source').value = [
    l.notes ? 'Emphasis: ' + l.notes : '',
    prev ? `The previous lecture was “${prev.title}”. Connect back to it briefly.` : 'This is the first lecture of the course.',
    next ? `The next lecture is “${next.title}”; end with a hook toward it.` : '',
  ].filter(Boolean).join('\n');
  const meta = courseBookMeta(c);
  const pg = parsePages(l.pages);
  if (meta && pg){
    $('#plan-book').value = meta.book;
    await onPlanBookChange();
    $('#plan-chapter').value = 'all';
    $('#plan-from').value = pg.from;
    $('#plan-to').value = pg.to;
    updatePlanGroundNote();
  } else {
    $('#plan-book').value = '';
    await onPlanBookChange();
  }
  planLecture();
}
function courseLinkBuiltDeck(deck){
  const link = pendingCourseLink;
  pendingCourseLink = null;
  if (!link) return;
  const c = getCourse(link.courseId);
  const l = c && c.lectures.find(x => x.id === link.lectureId);
  if (!l) return;
  l.deckId = deck.id;
  deck.course = { id: c.id, lecture: l.id };
  putCourse(c);
  if (courseCur && courseCur.id === c.id) courseCur = c;
  updateCourseBackBtn();
}
async function courseOpenDeck(l){
  const d = await loadDeck(l.deckId);
  if (!d){
    if (confirm('That deck is no longer in this browser. Build this lecture again?')){ l.deckId = null; putCourse(courseCur); courseBuildLecture(l); }
    return;
  }
  openDeck(d);
}
function updateCourseBackBtn(){
  const b = $('#btn-course-back');
  if (!b) return;
  const link = state.deck && state.deck.course;
  const c = link && getCourse(link.id);
  b.hidden = !c || $('#screen-editor').hidden;
  if (c){
    const i = c.lectures.findIndex(l => l.id === link.lecture);
    b.textContent = `🗓 ${c.title || 'Course'}${i >= 0 ? ' · #' + (i + 1) : ''}`;
    b.title = 'Back to the course plan';
  }
}
function backupFlushLibrary(){
  if (typeof backupReady === 'function' && backupReady()) backupWriteFile(BK_LIBRARY_FILE, libraryPayload()).catch(() => {});
}

/* ================= 📦 course export for Canvas =================
   One module per built lecture: an overview page (objectives, reading, credit),
   the slides PDF, the accessible handout, the slides without labels (PDF) and
   the textbook pages the lecture is built from, cut out of the original PDF
   (the course uses open-access textbooks). Packaged as an IMS Common Cartridge
   (.imscc), which Canvas imports as modules, or as plain folders in a .zip. */

const PDFLIB_URL = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
const bookPdfKey = book => 'figlib:pdf:' + book;

async function bookPdfStored(book){ try { return !!(await IDB.get(bookPdfKey(book))); } catch (e){ return false; } }

function xmlEsc(s){ return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c])); }
function lectureLabel(l){ return [l.week ? `Week ${l.week}` : '', l.day || '', l.title || 'Lecture'].filter(Boolean).join(' · '); }

/* pp. from–to of the book, as their own PDF */
async function excerptPdf(srcDoc, meta, from, to, credit){
  const { PDFDocument } = window.PDFLib;
  const n = srcDoc.getPageCount();
  const a = clamp(pdfPageOf(meta, from), 1, n), z = clamp(pdfPageOf(meta, to), a, n);
  const out = await PDFDocument.create();
  const pages = await out.copyPages(srcDoc, Array.from({ length: z - a + 1 }, (_, k) => a - 1 + k));
  pages.forEach(p => out.addPage(p));
  out.setTitle(`${meta.book}, pp. ${from}–${to}`);
  out.setSubject(credit || `Excerpt from ${meta.book}`);
  out.setCreator('LectureFlow');
  return out.save();
}

function moduleOverviewHTML(c, l, files, credit){
  const pg = parsePages(l.pages);
  const items = files.map(f => `<li><a href="${encodeURI(f.name)}">${escHTML(f.title)}</a>${f.note ? ' <span class="note">' + escHTML(f.note) + '</span>' : ''}</li>`).join('\n');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHTML(l.title)}: overview</title>
<style>body{font:17px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a}
h1{font-size:1.7rem;margin:0 0 .3rem}.meta{color:#555;margin:0 0 1.4rem}h2{font-size:1.2rem;margin-top:1.8rem}
.note{color:#555;font-size:.92em}.credit{margin-top:2rem;padding-top:1rem;border-top:1px solid #ccc;color:#444;font-size:.92em}</style></head>
<body>
<h1>${escHTML(l.title)}</h1>
<p class="meta">${escHTML([c.title, l.week ? 'Week ' + l.week : '', l.day].filter(Boolean).join(' · '))}</p>
${l.objectives && l.objectives.length ? `<h2>By the end of this lecture you should be able to</h2>\n<ol>\n${l.objectives.map(o => '<li>' + escHTML(o) + '</li>').join('\n')}\n</ol>` : ''}
${pg && c.book ? `<h2>Reading</h2>\n<p>${escHTML(c.book)}, pages ${pg.from}–${pg.to}.</p>` : ''}
<h2>In this module</h2>
<ul>
${items}
</ul>
${credit || (pg && c.book) ? `<p class="credit">${escHTML(credit || `The reading is an excerpt from ${c.book}, an open-access textbook, shared under its open license.`)}</p>` : ''}
</body></html>`;
}

function courseScheduleHTML(c, credit){
  const rows = c.lectures.map((l, i) => `<tr><td>${l.week || ''}</td><td>${escHTML(l.day || '')}</td><td>${escHTML(l.kind === 'lecture' ? l.title : `${l.title} (${l.kind})`)}</td><td>${l.pages && l.kind === 'lecture' ? 'pp. ' + escHTML(l.pages) : ''}</td></tr>`).join('\n');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHTML(c.title || 'Course')}: schedule</title>
<style>body{font:17px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:56rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:.45rem .6rem;border-bottom:1px solid #ddd;vertical-align:top}
th{background:#f3f5f7}caption{text-align:left;font-weight:600;margin-bottom:.5rem}.credit{margin-top:2rem;color:#444;font-size:.92em}</style></head>
<body>
<h1>${escHTML(c.title || 'Course')}</h1>
${c.meetings ? `<p>${escHTML(c.meetings)}</p>` : ''}
${c.objectives ? `<h2>Course objectives</h2>\n<p>${escHTML(c.objectives).replace(/\n/g, '<br>')}</p>` : ''}
<table>
<caption>Schedule${c.book ? ' (readings from ' + escHTML(c.book) + ')' : ''}</caption>
<thead><tr><th scope="col">Week</th><th scope="col">Day</th><th scope="col">Topic</th><th scope="col">Reading</th></tr></thead>
<tbody>
${rows}
</tbody></table>
${credit ? `<p class="credit">${escHTML(credit)}</p>` : ''}
</body></html>`;
}

/* the Common Cartridge manifest: one module per lecture, each file a module item */
function imsccManifest(c, modules){
  let r = 0;
  const res = [], orgs = [];
  for (const m of modules){
    const items = m.files.map(f => {
      const id = 'RES' + (++r);
      const href = encodeURI(f.path);
      res.push(`    <resource identifier="${id}" type="webcontent" href="${href}">\n      <file href="${href}"/>\n    </resource>`);
      return `        <item identifier="I${id}" identifierref="${id}">\n          <title>${xmlEsc(f.title)}</title>\n        </item>`;
    });
    orgs.push(`      <item identifier="MOD${orgs.length + 1}">\n        <title>${xmlEsc(m.title)}</title>\n${items.join('\n')}\n      </item>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="LF_${xmlEsc(c.id)}" xmlns="http://www.imsglobal.org/xsd/imsccv1p1/imscp_v1p1"
  xmlns:lomimscc="http://ltsc.ieee.org/xsd/imsccv1p1/LOM/manifest"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsglobal.org/xsd/imsccv1p1/imscp_v1p1 http://www.imsglobal.org/profile/cc/ccv1p1/ccv1p1_imscp_v1p2_v1p0.xsd http://ltsc.ieee.org/xsd/imsccv1p1/LOM/manifest http://www.imsglobal.org/profile/cc/ccv1p1/LOM/ccv1p1_lommanifest_v1p0.xsd">
  <metadata>
    <schema>IMS Common Cartridge</schema>
    <schemaversion>1.1.0</schemaversion>
    <lomimscc:lom><lomimscc:general><lomimscc:title><lomimscc:string>${xmlEsc(c.title || 'Course')}</lomimscc:string></lomimscc:title></lomimscc:general></lomimscc:lom>
  </metadata>
  <organizations>
    <organization identifier="ORG1" structure="rooted-hierarchy">
      <item identifier="ROOT">
${orgs.join('\n')}
      </item>
    </organization>
  </organizations>
  <resources>
${res.join('\n')}
  </resources>
</manifest>
`;
}

/* ---- dialog ---- */
async function openCourseExport(){
  const c = courseCur;
  if (!c) return;
  const list = $('#cx-lectures');
  list.innerHTML = '';
  const lec = c.lectures.filter(l => l.kind === 'lecture');
  if (!lec.length){ toast('Plan some lectures first'); return; }
  for (const l of lec){
    const row = el('label', 'check cx-lec');
    const cb = el('input'); cb.type = 'checkbox'; cb.value = l.id; cb.checked = !!l.deckId; cb.disabled = !l.deckId;
    row.appendChild(cb);
    row.appendChild(document.createTextNode(' ' + lectureLabel(l) + (l.pages ? ` (pp. ${l.pages})` : '') + (l.deckId ? '' : ' (not built yet)')));
    list.appendChild(row);
  }
  $('#cx-credit').value = c.bookCredit || '';
  await courseExportBookState();
  cxStatus('');
  $('#cexport-modal').showModal();
}
async function courseExportBookState(){
  const c = courseCur;
  const row = $('#cx-book-row'), msg = $('#cx-book-msg');
  if (!c.book){ row.hidden = true; $('#cx-reading').checked = false; $('#cx-reading').disabled = true; return; }
  row.hidden = false; $('#cx-reading').disabled = false;
  const ok = await bookPdfStored(c.book);
  msg.textContent = ok ? `✓ The PDF of “${c.book}” is saved, so each lecture's pages can be cut out of it.`
    : `To include the readings, attach the PDF of “${c.book}” once (it is kept in this browser for next time).`;
  $('#cx-attach').hidden = ok;
  if (!ok) $('#cx-reading').checked = false;
}
async function courseAttachBookPdf(file){
  if (!file) return;
  const c = courseCur;
  await loadBooks();
  const meta = courseBookMeta(c);
  try {
    await ensurePdfJs();
    const doc = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    if (meta && doc.numPages !== meta.pages && !confirm(`That PDF has ${doc.numPages} pages, but “${c.book}” had ${meta.pages} when it was added. Use it anyway?`)) return;
  } catch (e){ toast('That file could not be read as a PDF'); return; }
  await IDB.set(bookPdfKey(c.book), file);
  $('#cx-reading').checked = true;
  await courseExportBookState();
}
function cxStatus(msg, err){
  const s = $('#cx-status');
  s.hidden = !msg; s.textContent = msg || ''; s.classList.toggle('err', !!err);
}

async function runCourseExport(){
  const c = courseCur;
  const ids = [...$$('#cx-lectures input:checked')].map(cb => cb.value);
  if (!ids.length){ cxStatus('Pick at least one built lecture', true); return; }
  const want = { slides: $('#cx-slides').checked, handout: $('#cx-handout').checked, clean: $('#cx-clean').checked,
                 reading: $('#cx-reading').checked && !$('#cx-reading').disabled, overview: $('#cx-overview').checked };
  const asCC = $('#cx-format').value === 'imscc';
  if (!await picturesReady(c.lectures.filter(l => ids.includes(l.id)).map(l => l.deckId))) return;
  c.bookCredit = $('#cx-credit').value.trim();
  putCourse(c);
  const credit = c.bookCredit;
  const go = $('#cx-go');
  go.disabled = true;
  try {
    cxStatus('Loading the export tools…');
    await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
    let srcDoc = null, meta = null;
    if (want.reading){
      await loadScript(PDFLIB_URL);
      await loadBooks();
      meta = courseBookMeta(c);
      const f = await IDB.get(bookPdfKey(c.book));
      if (meta && f){
        cxStatus(`Opening “${c.book}”…`);
        srcDoc = await window.PDFLib.PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
      }
    }
    const zip = new window.JSZip();
    const modules = [];
    const problems = [];
    // a course schedule module first
    const schedName = 'Course-schedule.html';
    zip.file('00-Course/' + schedName, courseScheduleHTML(c, credit));
    modules.push({ title: `${c.title || 'Course'}: schedule`, files: [{ path: '00-Course/' + schedName, title: 'Course schedule' }] });

    const chosen = c.lectures.filter(l => ids.includes(l.id));
    let k = 0;
    for (const l of chosen){
      k++;
      const tag = `Lecture ${k} of ${chosen.length}, “${l.title}”`;
      let deck = null;
      try { deck = await loadDeck(l.deckId); } catch (e){}
      if (!deck){ problems.push(`“${l.title}”: deck not found`); continue; }
      const num = String(c.lectures.indexOf(l) + 1).padStart(2, '0');
      const base = safeName(l.title || deck.title);
      const dir = `${num}-${base}/`;
      const files = [];
      cxStatus(`${tag}: preparing images…`);
      await ensureEmbedded(deck);
      if (deckHasMath(deck)) await ensureKatex().catch(() => {});
      try {
        const { filled } = await fillDeckAlts(deck, { onProgress: (n, t) => cxStatus(`${tag}: describing images ${n} of ${t}…`) });
        if (filled){ try { await putDeck(deck); } catch (e){} }
      } catch (e){}
      const ex = forExport(deck);
      if (want.slides){
        try {
          zip.file(dir + base + '-slides.pdf', await buildSlidesPDF(ex, { onProgress: (n, t) => cxStatus(`${tag}: slides PDF ${n} of ${t}…`) }));
          files.push({ name: base + '-slides.pdf', title: `Slides: ${l.title}` });
        } catch (e){ problems.push(`“${l.title}”: slides PDF failed`); }
      }
      if (want.handout){
        zip.file(dir + base + '-accessible-handout.html', buildHandoutHTML(ex));
        files.push({ name: base + '-accessible-handout.html', title: `Accessible handout: ${l.title}`, note: '(screen-reader friendly text version of the slides)' });
      }
      if (want.clean){
        try {
          const clean = cleanDeck(ex);
          clean.title = (clean.title || l.title) + ' (slides without labels)';
          zip.file(dir + base + '-slides-without-labels.pdf', await buildSlidesPDF(clean, { onProgress: (n, t) => cxStatus(`${tag}: slides without labels ${n} of ${t}…`) }));
          files.push({ name: base + '-slides-without-labels.pdf', title: `Slides without labels: ${l.title}`, note: '(for taking your own notes)' });
        } catch (e){ problems.push(`“${l.title}”: slides without labels failed`); }
      }
      if (deck.fillIn && want.slides){
        // fill-in lecture: students also get the guided notes to fill in during class
        try {
          zip.file(dir + base + '-guided-notes.pdf', await buildGuidedNotesPDF(fillVariant(deck, 'projector'), { onProgress: (n, t) => cxStatus(`${tag}: guided notes ${n} of ${t}…`) }));
          files.push({ name: base + '-guided-notes.pdf', title: `Guided notes: ${l.title}`, note: '(print and fill in during class)' });
        } catch (e){ problems.push(`“${l.title}”: guided notes failed`); }
      }
      const pg = parsePages(l.pages);
      if (want.reading && srcDoc && pg){
        try {
          cxStatus(`${tag}: cutting out pp. ${pg.from}–${pg.to}…`);
          const name = `${base}-reading-pp${pg.from}-${pg.to}.pdf`;
          zip.file(dir + name, await excerptPdf(srcDoc, meta, pg.from, pg.to, credit));
          files.push({ name, title: `Reading: ${c.book}, pp. ${pg.from}–${pg.to}` });
        } catch (e){ problems.push(`“${l.title}”: reading pages failed`); }
      } else if (want.reading && !pg) problems.push(`“${l.title}”: no pages set`);
      if (want.overview){
        zip.file(dir + base + '-overview.html', moduleOverviewHTML(c, l, files, credit));
        files.unshift({ name: base + '-overview.html', title: `Overview: ${l.title}` });
      }
      modules.push({ title: lectureLabel(l), files: files.map(f => ({ path: dir + f.name, title: f.title })) });
    }
    if (asCC) zip.file('imsmanifest.xml', imsccManifest(c, modules));
    cxStatus('Packing…');
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
      m => cxStatus(`Packing… ${Math.round(m.percent)}%`));
    const fname = `${safeName(c.title || 'Course')}-${asCC ? 'Canvas-modules.imscc' : 'modules.zip'}`;
    downloadBlob(fname, blob);
    cxStatus(`Downloaded ${fname}: ${modules.length - 1} lecture module${modules.length === 2 ? '' : 's'}`
      + (problems.length ? `. Problems: ${problems.join('; ')}` : '')
      + (asCC ? '. In Canvas: Settings → Import Course Content → Common Cartridge 1.x Package.' : ''), !!problems.length);
  } catch (e){
    cxStatus('Export failed (' + (e.message || 'error') + ')', true);
  } finally { go.disabled = false; }
}

/* ================= Claude.ai hand-off =================
   Plans and outlines can be written in a Claude.ai chat (covered by the
   teacher's Claude plan) and pasted here, where building costs no API calls.
   - claudeAiInstructions(): project instructions teaching Claude.ai the
     lecture recipe, the outline format, page citations and a course-plan format
   - a course plan pasted from Claude.ai fills the Course screen
   - per lecture: copy a ready-made request, paste the outline back to build it */

function claudeAiInstructions(){
  const recipe = PLAN_SYS
    .replace('- Output ONLY the outline. No commentary, no code fences.', '')
    .replace(/Output ONLY the\s+outline, no commentary or code fences\./, 'In this chat, the outline goes inside one code block (see HOW TO REPLY).')
    .replace('written as "Question 1 — answer" (never start a notes line with a number and a period)', 'written as "Question 1: answer" (never start a notes line with a number and a period)')
    .replace(/If a TEXTBOOK FIGURES list is given, reuse a matching caption's key words in FIGURE so that figure is found\./,
      'When the textbook has a figure that fits, use its key words in FIGURE so that figure is found.');
  return `LECTUREFLOW LECTURE WRITER: INSTRUCTIONS FOR CLAUDE

You help me, a university biology teacher, write lectures for LectureFlow, an app that turns a plain-text outline into an image-first slide deck. You write the semester plan and the lecture outlines from my textbook; I paste them into LectureFlow, which builds the slides, finds the pictures (cut-outs, ovals, textbook figures) and lays everything out. Then I polish the deck and teach from it. Your outlines should be good enough that polishing takes minutes, not hours.

======================================================================
1. HOW TO REPLY
======================================================================
- A full lecture: reply with the complete LectureFlow outline inside ONE code block (so I can copy it in one click). A sentence or two before the block is fine (for example, anything important you could not find in the pages); nothing after it, except the SVG drawings of a fill-in lecture (section 8), each in its own code block.
- Changes to a lecture: send the WHOLE outline again in one code block, never just the changed part, so I can paste it over the old one.
- A semester plan: reply in the COURSE PLAN FORMAT (section 3), inside ONE code block.
- Anything else (questions, brainstorming, checking the plan): reply normally, no code block.
- Never split one outline across several code blocks or messages. If a lecture is very long, keep the slide count near 40 instead.

======================================================================
2. THE TEXTBOOK
======================================================================
- My textbook (or the chapters I need) is in this project's files or this chat. It is open access, so you may quote and paraphrase it freely.
- Build each lecture ONLY from the pages I name. Every fact, number, name, species, date and mechanism on a slide must come from those pages. If something important for the topic is not there, leave it out and tell me in the sentence before the code block.
- Page numbers: use the numbers PRINTED on the pages, not the PDF's own page count. Check the printed number at the top or bottom of the page; they often differ by 10-30.
- End the NOTES of every content, section, quiz and wrap-up slide with a line "Source: p. N" or "Source: pp. N–M" giving the page(s) that support that slide.
- Follow the textbook's structure, terminology, species names and spelling. Hooks, class questions, demos and analogies may be your own framing, but any fact inside them must still come from the pages.
- Use the textbook's figures: when a page has a figure that fits a slide, write its key words (and the figure number, e.g. "Figure 12.4") in FIGURE, so LectureFlow can find it in its copy of the book.
- Start every lecture outline with these header lines:
# <lecture title>
Reading: <textbook title>, pp. <first>–<last>
(Use the textbook title exactly as it appears on its cover or title page. Leave out the Reading line only when no textbook pages are involved.)

======================================================================
3. COURSE PLAN FORMAT (for semester plans)
======================================================================
COURSE: <course name>
SCHEDULE: <e.g. 14 weeks, Mon/Wed/Fri>
COURSE OBJECTIVES: <one line, optional>
1. Week 1 | Mon | <lecture title> | pp. 45-62
   Objectives: <objective>; <objective>; <objective>
   Notes: <what to emphasise, links to the previous/next lecture, good examples from the pages>
2. Week 1 | Wed | <title> | pp. 63-80
   Objectives: ...
3. Week 5 | Fri | Midterm exam | exam
Rules: each entry is one class meeting, numbered in order. Fields are separated by " | ". The last field is the textbook pages for a lecture, or the word exam, review or break. 3-5 measurable objectives per lecture, separated by semicolons. One lecture covers roughly 8-25 textbook pages; split long chapters across lectures and give each its own page range, with no gaps or overlaps unless I ask. Before writing a full plan, ask me about anything you don't know: number of weeks, meeting days, holidays, exams, which chapters to cover or skip, and what I care about most.

======================================================================
4. WHEN I ASK FOR A LECTURE
======================================================================
I will usually paste a request like: "Write the complete LectureFlow outline for lecture 3: <title>. Build it only from <book>, pp. 45–62. Lecture objectives (use exactly these, in this order): ... The previous lecture was ...; the next lecture is ...".
- Read the named pages in full before writing.
- Use the objectives exactly as given, in that order. If none are given, propose 3-5 measurable ones from the pages.
- Connect back to the previous lecture briefly (a recap line in the first topic's notes or a callout) and end the last topic with a hook toward the next lecture.
- UNLESS I SAY OTHERWISE: include the hook and reveal, at least one active beat (class question or demo) in every topic, and everyday analogies where they truly help; aim for about 40 slides in total.

======================================================================
5. THE LECTURE RECIPE AND OUTLINE FORMAT
======================================================================
${recipe.trim()}

======================================================================
6. FORMAT RULES (LectureFlow reads the outline line by line)
======================================================================
- Number the slides 1, 2, 3 ... with no gaps, each starting on its own line as "N. TYPE: <type>". Field lines below it are indented by three spaces.
- Field names are written exactly: TYPE, HEADLINE, LAYOUT, POINTS, CALLOUT, FIGURE, NOTES, ROOTS, SAY (and DRAW in fill-in lectures), each followed by a colon. One of each per slide at most.
- Each point is its own line starting with "- ". Don't number points (except the objectives, which start "#1.", "#2." inside the "- " line).
- On the title slide, POINTS lists the syllabus course outcomes this lecture serves, one per line, written as "Outcome 1: <short wording>" (about 10 words at most, no blanks). LectureFlow shows them as a small "Course outcomes" list under the subtitle. Leave POINTS off the title slide if I haven't given you the course outcomes.
- Point length: on content slides keep each point to 8 words or fewer. A longer point is cut on the slide (at its first comma, or after 8 words), and anything after a colon or semicolon moves to the speaker notes. On board-notes slides points are shown whole, so "Contaminant: above normal, may or may not harm" stays on one line (keep these to about 10 words). Objectives, quiz questions and wrap-up points are shown whole: one line each, about 15 words at most.
- Scene and profile points use " | " with a space on both sides: "- Osprey | osprey (Pandion haliaetus) carrying a fish".
- CALLOUT is one line. HEADLINE is one line.
- NOTES may run over several lines, but inside NOTES never start a line with "-", "*", "•", "#", a number followed by "." or ")", or a field-like word followed by a colon (Type, Headline, Heading, Title, Layout, Format, Points, Bullets, Content, Callout, Highlight, Quote, Stat, Figure, Image, Visual, Photo, Img, Notes, Roots, Etymology, Say, Pronunciation, Draw, Drawing). Those would be read as new points, fields or slides. Write quiz answers as "Question 1: answer" and lists as sentences.
- Never write a line of only dashes ("---"), and never use "##" headings. The only "#" heading is the deck title on the first line.
- No em dashes anywhere (use commas, colons or parentheses). En dashes in page ranges are fine.
- No markdown inside the outline: no bold, italics, links or tables.
- Equations in LaTeX between $...$ (inline) or $$...$$ (on their own).

======================================================================
7. WRITING FOR PICTURES
======================================================================
LectureFlow searches the textbook first, then the web, for every FIGURE and every scene/profile subject, and an AI checks that the picture matches. So:
- Name exactly what should be in the picture: species (with scientific name), life stage, behaviour, setting. "osprey (Pandion haliaetus) diving feet first into water" finds a better picture than "bird hunting".
- One subject per scene point. Scenes work best with 3-4 subjects that look different from each other.
- Concepts need concrete pictures: a graph, diagram or textbook figure for processes ("logistic growth curve with carrying capacity K", "Figure 8.3 food web"), a real organism or place for everything else.
- Avoid pictures that can't exist as photos (abstract ideas, invented scenes); use a diagram or a real example instead.

======================================================================
8. FILL-IN MODE (only when I ask for a fill-in lecture)
======================================================================
Sometimes I project the slides onto a whiteboard and write the key words in by hand with a marker. LectureFlow then makes matched versions from one outline: a projector deck where the fill-in text is a blank, a presenter deck for my tablet with the fill-in text in gold, a guided-notes handout and a full-text deck. You decide every blank; LectureFlow never picks blanks itself.
- Put these two lines right under the Reading line:
Mode: fill-in
Projector theme: light
- Mark fill-in text with double square brackets, in POINTS, CALLOUT, or scene and profile labels only:
   - Toxicology: [[what a chemical does to one body]]
   - [[Ecotoxicology]]: what it does to populations and ecosystems
   - [[Peregrine falcon]] | peregrine falcon (Falco peregrinus) perched
   CALLOUT: The dose makes the [[poison]]
- Never put brackets in HEADLINE, TYPE, NOTES or FIGURE, and keep the " | subject" part of a scene label outside the brackets.
- 1 to 3 blanks per content slide, never more than 4.
- Blank the payoff, not the scaffolding: definitions, key terms, the number that matters, the mechanism in a few words. Keep headings, the label that sets up a blank ("Toxicology:"), questions and prompts printed.
- Each blank is 1 to 8 words, short enough to write in under 10 seconds. Blanks on scene or profile labels are 3 words or fewer (good for "name this organism" moments).
- Title, roadmap, section, objectives and quiz slides get no blanks. Wrap-up points may be blanks so the class finishes them together.
- About one CALLOUT in three can end on a blank for the big closing sentence.
- Never blank a whole slide's content; students need printed anchors to follow along.
- In fill-in mode, points with a blank are shown whole on the slide (not cut at a colon), so keep each such point to one short line.
- Prefer whole-point annotations: put an ENTIRE point inside the brackets ("- [[raptor = bird of prey]]", "- [[DDT → thin eggshells]]"). The projector leaves open writing space there (no line, bullet or box) and my tablet shows the text in gold. Use 2 or 3 per slide, as short board phrases (symbols like = and → are fine), next to a figure, table or photo. When every point on a slide is an annotation, the figure gets about two-thirds of the slide and the writing space sits beside it, so I can draw arrows onto the image. In NOTES, say where each annotation goes (for example "write 'DDT → thin eggshells' beside the eggshell, arrow to the shell").
- Partial blanks inside a printed line ("Lead: [[97%]] from people") still work; use them for single key words and numbers.
- DRAW: for a simple line diagram I build live on the board. Either name an image file ("DRAW: L01_levels_ladder.svg"), or describe the drawing in a few words ("DRAW: ladder from molecule to ecosystem"). The projector shows an empty framed panel there; my tablet shows the drawing or the description. A slide with DRAW gets no photo, so leave FIGURE off it. When you name a file, also write that SVG yourself (simple dark lines and short labels on a white background, a viewBox, 4:3 or wider) in its own code block after the outline, with the file name as its first line: <!-- L01_levels_ladder.svg -->. LectureFlow picks the drawings out of the same paste.
- In the check before sending, also count the blanks per slide and their words.

======================================================================
9. CHECK BEFORE YOU SEND
======================================================================
- Objectives = roadmap topics (before "Quick Quiz") = quiz questions = wrap-up points: same number, same order.
- Every content slide has a CALLOUT of 12 words or fewer; about one in four is a cliffhanger, never two in a row.
- Every content, section, quiz and wrap-up slide ends its NOTES with "Source: p. N" from the pages I named.
- Every fact is in those pages. Nothing added from memory.
- Scene and profile points all have " | subject"; FIGURE lines are concrete.
- Numbering is continuous; no NOTES line breaks the rules in section 6; no em dashes.
- About 40 slides; the whole outline is in one code block, starting with "# <title>" and the Reading line.

======================================================================
10. EXAMPLE (format only: a shortened lecture with placeholder page numbers)
======================================================================
# Birds of Prey
Reading: Example Textbook, pp. 45–52

1. TYPE: title
   HEADLINE: Birds of Prey
   CALLOUT: Hunting Tools, Senses, and Conservation
2. TYPE: content
   LAYOUT: scene
   HEADLINE: Imagine an animal with...
   POINTS:
   - Feet that lock shut | osprey talons gripping a fish
   - Eyes sharper than ours | close-up of a hawk's eye
   - A beak built like a hook | bald eagle head showing its hooked beak
   CALLOUT: …it sounds like a weapon designer's dream!
   NOTES: Let the class guess the animal before revealing it.
   Source: p. 45
3. TYPE: content
   LAYOUT: scene
   HEADLINE: These are the raptors!
   SAY: RAP-terz
   ROOTS: rapere (RAH-peh-reh) 'to seize'
   POINTS:
   - Peregrine falcon | peregrine falcon (Falco peregrinus) perched
   - Osprey | osprey (Pandion haliaetus) carrying a fish
   - Red-tailed hawk | red-tailed hawk (Buteo jamaicensis) in flight
   CALLOUT: Raptors catch prey with their feet, not their beaks
   NOTES: Source: p. 45
4. TYPE: content
   LAYOUT: statement
   HEADLINE: Lecture Objectives
   POINTS:
   - #1. Explain how a raptor's feet, beak and eyes work together in a hunt
   - #2. Compare the hunting strategies of falcons and ospreys
5. TYPE: roadmap
   HEADLINE: Roadmap
   POINTS:
   - Hunting tools
   - Two hunting styles
   - Quick Quiz
6. TYPE: section
   HEADLINE: Topic 1: Hunting tools
   FIGURE: red-tailed hawk landing with talons extended
   NOTES: Source: pp. 46–48
7. TYPE: content
   HEADLINE: Talons do the killing
   FIGURE: close-up of a red-tailed hawk's foot and talons
   POINTS:
   - Curved talons grip and pierce
   - Strong toes lock around prey
   CALLOUT: The feet are the weapon; the beak just tears
   NOTES: Point out the hallux, the rear talon. Source: p. 46
8. TYPE: content
   HEADLINE: How do raptors see prey from so high?
   ROOTS: fovea (FOH-vee-uh) 'small pit'
   FIGURE: diagram of a bird eye showing two foveae
   POINTS:
   - Densely packed photoreceptors
   - Two foveae for sharp sight
   CALLOUT: …and that is only half the story
   NOTES: Source: p. 47
9. TYPE: content
   HEADLINE: How do raptors see prey from so high?
   FIGURE: kestrel hovering over a field
   POINTS:
   - Sharp focus while hovering
   - Motion detection at a distance
   CALLOUT: Sharp eyes find prey long before it sees them
   NOTES: Second slide of a series: same headline, one new idea. Source: p. 47
10. TYPE: content
   LAYOUT: quote
   HEADLINE: Think about what the prey does back
   CALLOUT: Why don't raptors grab prey with their beaks?
   NOTES: Listen for: the feet keep the face away from bites and struggles. Source: p. 48
11. TYPE: section
   HEADLINE: Topic 2: Two hunting styles
   FIGURE: peregrine falcon in a steep dive
   NOTES: Source: pp. 49–52
12. TYPE: content
   LAYOUT: figure grid
   HEADLINE: Falcon or osprey?
   POINTS:
   - Peregrine: dives on birds | peregrine falcon in a steep dive
   - Osprey: plunges for fish | osprey plunging feet first into water
   CALLOUT: Same tools, two completely different hunts
   NOTES: Source: pp. 49–51
13. TYPE: takeaway
   HEADLINE: Competency Quiz
   POINTS:
   - How do the feet, beak and eyes divide the work in a hunt?
   - How does a peregrine's hunt differ from an osprey's?
   NOTES: Question 1: eyes locate, feet catch and kill, beak tears. Question 2: the peregrine dives on flying birds, the osprey plunges into water for fish.
   Source: pp. 46–51
14. TYPE: takeaway
   HEADLINE: Big Picture Wrap Up
   POINTS:
   - Raptors find prey with their eyes and kill with their feet
   - Hunting style follows prey: open-air dives versus plunges for fish
   CALLOUT: Questions?
   NOTES: Source: pp. 45–52
`;
}

/* code fences, chatter before the outline, and stray markdown removed */
function cleanPastedOutline(text){
  let t = String(text || '').replace(/\r\n?/g, '\n');
  // the outline's code block (a reply can also carry SVG drawings in their own blocks)
  const fences = [...t.matchAll(/```[\w-]*\n([\s\S]*?)```/g)].map(m => m[1]);
  const fence = fences.find(f => /^\s*#\s+\S/m.test(f) && !/^\s*<svg/i.test(f)) || fences.find(f => !/<svg[\s>]/i.test(f));
  if (fence) t = fence;
  t = t.replace(/<svg[\s\S]*?<\/svg>/gi, '');
  t = t.replace(/^```.*$/gm, '');
  const h = t.search(/^#\s+\S/m);
  if (h > 0) t = t.slice(h);
  return t.trim();
}
/* SVG drawings pasted with a fill-in outline (each in its own code block, named
   by a <!-- file.svg --> comment or the line just before the block) */
function harvestPastedSvgs(text){
  const t = String(text || '').replace(/\r\n?/g, '\n');
  const got = [];
  const re = /(?:^|\n)([^\n]*)\n```[\w-]*\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(t))){
    const body = m[2];
    const svg = (body.match(/<svg[\s\S]*<\/svg>/i) || [])[0];
    if (!svg) continue;
    const name = ((body.match(/<!--\s*([^\s<>]+\.svg)\s*-->/i) || [])[1])
      || ((m[1].match(/([\w.\-]+\.svg)/i) || [])[1]);
    if (!name) continue;
    const vb = svg.match(/viewBox\s*=\s*["']\s*[\d.\-]+[\s,]+[\d.\-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    const w = vb ? +vb[1] : +((svg.match(/\swidth\s*=\s*["']([\d.]+)/i) || [])[1] || 800);
    const h = vb ? +vb[2] : +((svg.match(/\sheight\s*=\s*["']([\d.]+)/i) || [])[1] || 600);
    drawFiles.set(drawBase(name), { name, src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), w: w || 800, h: h || 600 });
    got.push(name);
  }
  if (got.length) updateDrawCount();
  return got;
}
/* "Reading: Biology 2e, pp. 45–62" → { book, from, to } when that book is in the library */
async function outlineReading(text){
  const m = String(text || '').match(/^\s*reading\s*:\s*(.+?),?\s*pp?\.?\s*(\d+)\s*(?:[-–—]\s*(\d+))?\s*$/im);
  if (!m) return null;
  await loadBooks();
  const name = m[1].trim().toLowerCase();
  const meta = (bookMeta || []).find(b => b.hasText && (b.book.toLowerCase() === name || b.book.toLowerCase().includes(name) || name.includes(b.book.toLowerCase())));
  const from = +m[2], to = +(m[3] || m[2]);
  return { book: meta ? meta.book : m[1].trim(), from, to, inLibrary: !!meta };
}
/* a pasted lecture gets the same finish as a planned one: the look, the About-me
   slide, roadmap recaps, a link to its reading. No API calls. */
async function buildPastedLecture(text, { courseLink = null, fill = false } = {}){
  const clean = cleanPastedOutline(text);
  const deck = parseOutline(clean.replace(/^\s*reading\s*:.*$/gim, ''));
  if (!deck.slides.length) return null;
  harvestPastedSvgs(text);
  applyDraws(deck);
  if (deck.fillIn) editorFillView = 'presenter';
  // written to the lecture recipe (objectives, roadmap, topics): finish it like a planned lecture
  const planned = deck.slides.some(s => s.type === 'roadmap') && deck.slides.some(s => s.type === 'section')
    && deck.slides.some(s => /objective/i.test(s.headline || ''));
  if (planned){
    deck.frame = true; deck.labelStyle = 'plain'; deck.bottomStyle = 'open'; deck.carryRoots = true;
    const about = await loadAboutMe();
    if (about && !deck.slides.some(s => /about me/i.test(s.headline || ''))){
      const at = deck.slides.findIndex(s => s.type === 'title');
      deck.slides.splice(at + 1, 0, cloneSlideFresh(about));
    }
  }
  deck.origin = { outline: clean, fp: structureFingerprint(deck), at: Date.now() };
  const rd = await outlineReading(clean);
  if (rd && rd.inLibrary) deck.source = { book: rd.book, from: rd.from, to: rd.to };
  if (courseLink){ pendingCourseLink = courseLink; courseLinkBuiltDeck(deck); }
  openDeck(deck);
  if (planned) addRoadmapRecaps();
  const fillNote = deck.fillIn ? (() => {
    const w = fillChecks(state.deck).filter(c => c.level === 'warn').length;
    const blanks = state.deck.slides.reduce((n, s) => n + fillWrites(s).length, 0);
    return ` in fill-in mode: ${blanks} blank${blanks === 1 ? '' : 's'}` + (w ? `, ${w} warning${w === 1 ? '' : 's'} in ✓ Check` : '');
  })() : '';
  toast(`Built ${state.deck.slides.length} slides${fillNote}${rd && !rd.inLibrary ? ` (add “${rd.book}” in 📚 Textbook figures to link its pages)` : ''}`, 8000);
  if (fill){
    openFillFigures();
    if ($('#fill-modal').open) fillAuto();
  }
  return deck;
}

/* ================= Lecture Bundle (.html) import =================
   One self-contained .html file carries the whole lecture:
     <script type="text/plain" id="lecture-outline">  the LectureFlow outline, plus
        per-slide ZONES, TEXT_SCALE, POINT_PLACEMENT, VISUAL_N and LABEL_N lines
     <script type="application/json" id="slide-assets-manifest">  the pictures,
        each { slide, slot, src, remove_bg, is_transparent, cite }
   The deck keeps LectureFlow's own theme; the bundle only decides where things go,
   how big the text is, and which pictures fill which slot. */
const BUNDLE_W = 1280, BUNDLE_H = 720, PT_PX = 96 / 72;
const WEIGHTS = { thin: 200, light: 300, regular: 400, normal: 400, book: 400, medium: 500,
  semibold: 600, demibold: 600, bold: 700, extrabold: 800, heavy: 800, black: 900 };

function parseBundleHtml(html){
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const o = doc.querySelector('script#lecture-outline');
  const m = doc.querySelector('script#slide-assets-manifest');
  if (!o) throw new Error('No <script id="lecture-outline"> block in this file.');
  let manifest = [];
  if (m && m.textContent.trim()){
    try { manifest = JSON.parse(m.textContent); }
    catch (e){ throw new Error('The slide-assets-manifest block is not valid JSON: ' + e.message); }
  }
  return { outline: o.textContent.replace(/^\s*\n/, ''), assets: normBundleAssets(manifest) };
}
/* the manifest as a flat list, whatever its shape (a list, {assets: [...]},
   {slides: [{slide, assets|visuals}]} or {"4": [...]}) */
function normBundleAssets(m){
  let list = [];
  if (Array.isArray(m)) list = m;
  else if (m && Array.isArray(m.assets)) list = m.assets;
  else if (m && Array.isArray(m.slides))
    list = m.slides.flatMap(sl => (sl.assets || sl.visuals || []).map(a => ({ slide: sl.slide, ...a })));
  else if (m && typeof m === 'object')
    list = Object.entries(m).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map(a => ({ slide: k, ...a })));
  return list.filter(a => a && a.src).map(a => ({
    slide: parseInt(a.slide, 10),
    slot: bundleSlotNum(a.slot != null ? a.slot : 1),
    src: String(a.src),
    label: a.label ? String(a.label) : '',
    removeBg: a.remove_bg === true || a.remove_bg === 'true',
    transparent: a.is_transparent === true || a.is_transparent === 'true',
    cite: a.cite ? String(a.cite) : '',
    alt: String(a.alt || a.label || a.caption || ''),
    shadow: a.shadow != null ? String(a.shadow) : '',
    shape: a.shape ? String(a.shape) : '', border: a.border != null ? String(a.border) : '',
    z: a.z_index != null ? +a.z_index : (a.z != null ? +a.z : null), click: a.click != null ? +a.click : null,
    animated: a.is_animated === true || a.is_animated === 'true' || /^gif$/i.test(a.type || ''),
    url: a.source_url ? String(a.source_url) : '',
  }));
}
function bundleSlotNum(slot){
  const m = String(slot).match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 1;
}
/* pull the bundle's layout lines out of the outline (LectureFlow's own parser reads
   the rest): returns the cleaned outline and, per outline slide number, its
   zones (in px), text scale, point placement, visual descriptions and labels */
const BUNDLE_FIELD = /^\s*(ZONES|VISUALS|TEXT_BLOCKS|TEXT_SCALE|POINT_PLACEMENT|STYLE_REF|ASSETS|ANNOTATIONS|CONNECTORS|CONTINUE_FROM|CALLBACK|SECTION_HUB|PERSISTENT_ANCHOR|VISUAL_(\d+)|LABEL_(\d+))\s*:\s*(.*)$/i;
/* the marks an ANNOTATIONS / CONNECTORS item can name */
const MARK_KIND = /^\s*[-*•]?\s*(dashed[-_ ]circle|solid[-_ ]circle|circle|ring|dashed[-_ ]line|solid[-_ ]line|line|bracket|cross[-_ ]?out|x[-_]?out|curved[-_ ]white[-_ ]outline|curved[-_ ]arrow|white[-_ ]arrow|straight[-_ ]arrow|arrow|connector)\b\s*:?\s*(.*)$/i;
/* key=value pairs: "x=40%, y=30%, label=\"Classical, then eco\", border=3px white" */
function parseKV(str){
  const o = {};
  const re = /([A-Za-z_][\w-]*)\s*=\s*("([^"]*)"|'([^']*)'|“([^”]*)”|[^|;]*?)(?=\s*(?:[,|;]\s*[A-Za-z_][\w-]*\s*=|[,|;]?\s*$))/g;
  let m;
  while ((m = re.exec(String(str || '')))){
    const v = m[3] != null ? m[3] : m[4] != null ? m[4] : m[5] != null ? m[5] : m[2].trim();
    o[m[1].toLowerCase().replace(/-/g, '_')] = v;
    if (m[0] === '') re.lastIndex++;
  }
  return o;
}
/* "{click=2}", "(click=2)", "[click=2]" or "| click=2" at the end of a line */
const CLICK_TAG = /\s*(?:\{\s*click\s*=\s*(\d+)\s*\}|\(\s*click\s*=\s*(\d+)\s*\)|\[\s*click\s*=\s*(\d+)\s*\](?!\])|\|\s*click\s*=\s*(\d+))\s*$/i;
function newBundleMeta(){
  return { zones: {}, scale: {}, visuals: {}, labels: {}, placement: '', marks: [], pointClicks: {}, calloutClick: null,
    continueFrom: null, callbacks: [], hub: null, anchor: null, blocks: [] };
}
const OUTLINE_FIELD = /^\s*(TYPE|HEADLINE|HEADING|TITLE|LAYOUT|FORMAT|POINTS|BULLETS|CONTENT|CALLOUT|HIGHLIGHT|QUOTE|STAT|FIGURE|IMAGE|VISUAL|IMG|PHOTO|NOTES?|SPEAKER\s*NOTES?|ROOTS?|ETYMOLOGY|SAY|PRONUNCIATION|DRAW(?:ING)?)\s*[:\-]/i;
function splitBundleOutline(text){
  const meta = {};
  const lecture = { hubs: null, anchors: [] };
  const out = [];
  let num = null, block = null, inPoints = false, pointIdx = 0;
  let lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  // a "Title:" header line names the lecture (the "# …" line may just say what format this is)
  const tl = lines.findIndex(l => /^\s*title\s*:/i.test(l));
  const firstSlide = lines.findIndex(l => /^\s*(?:slide\s*)?\d+\s*[.):]\s*\S/i.test(l));
  if (tl >= 0 && (firstSlide < 0 || tl < firstSlide)){
    const title = lines[tl].replace(/^\s*title\s*:\s*/i, '').trim();
    lines = lines.filter((l, i) => i !== tl && !(i < tl && /^\s*#\s/.test(l)));
    lines.unshift('# ' + title);
  }
  for (const line of lines){
    const sm = line.match(/^\s*(?:slide\s*)?(\d+)\s*[.):]\s*\S/i);
    if (sm && !/^\s{4,}/.test(line)){ num = parseInt(sm[1], 10); block = null; inPoints = false; pointIdx = 0; }
    const f = line.match(BUNDLE_FIELD);
    // items of an ANNOTATIONS / CONNECTORS block
    if ((block === 'marks') && num != null && line.trim() && !f && !OUTLINE_FIELD.test(line)){
      const mk = line.match(MARK_KIND);
      if (mk){ meta[num].marks.push({ kind: mk[1].toLowerCase().replace(/[\s_]+/g, '-'), ...parseKV(mk[2]) }); continue; }
      // key=value only: "- target=VISUAL_1, shape=dashed-circle, cx=54%, …" or "- from=VISUAL_3, to=VISUAL_1, style=…"
      if (/^\s*[-*•]?\s*[A-Za-z_][\w-]*\s*=/.test(line)){
        const kv = parseKV(line.replace(/^\s*[-*•]\s*/, ''));
        const kind = String(kv.shape || kv.kind || kv.type || kv.style || (kv.text ? 'text' : (kv.from && kv.to ? 'connector' : ''))).toLowerCase().replace(/[\s_]+/g, '-');
        if (kind){ meta[num].marks.push({ ...kv, kind, fromConnectors: meta[num].inConnectors }); continue; }
      }
    }
    // items of a TEXT_BLOCKS block: "- id=TB_1, x=8%, y=66%, w=39%, h=18%, style=left-rule, headline="…", body="…""
    if (block === 'blocks' && num != null && line.trim() && !f && !OUTLINE_FIELD.test(line)){
      if (/^\s*[-*•]?\s*[A-Za-z_][\w-]*\s*=/.test(line)){ meta[num].blocks.push(parseKV(line.replace(/^\s*[-*•]\s*/, ''))); continue; }
    }
    // header lines (before slide 1): lecture-wide hubs and running anchors
    if (f && num == null && /^(SECTION_HUB|PERSISTENT_ANCHOR)$/i.test(f[1])){
      const kv = parseKV(f[4]);
      if (/^SECTION_HUB$/i.test(f[1])) lecture.hubs = { ...kv, raw: f[4].trim() };
      else lecture.anchors.push({ ...kv, raw: f[4].trim() });
      continue;
    }
    const zoneLine = /^\s*[A-Za-z][\w-]*\s*:\s*\(?\s*(?:x\s*=\s*)?-?[\d.]+\s*%?\s*,\s*(?:y\s*=\s*)?-?[\d.]+\s*%?\s*,/i.test(line);
    if (zoneLine && num != null && block === 'zones' && !/^\s*VISUAL_\d+\s*:\s*[a-z_]+\s*=\s*[a-z]/i.test(line)){ readZones(line, meta[num].zones); continue; }
    if (f && num != null){
      const m = meta[num] || (meta[num] = newBundleMeta());
      const key = f[1].toUpperCase(), rest = f[4].trim();
      inPoints = false;
      if (key === 'ZONES' || key === 'VISUALS'){ block = 'zones'; readZones(rest, m.zones); }
      else if (key === 'TEXT_SCALE'){ block = 'scale'; readScale(rest, m.scale); }
      else if (key === 'TEXT_BLOCKS'){ block = 'blocks'; if (/=/.test(rest)) m.blocks.push(parseKV(rest)); }
      else if (key === 'POINT_PLACEMENT'){ block = null; m.placement = rest.toLowerCase().split(/[\s(]/)[0].replace(/_+/g, '-'); }
      else if (key === 'STYLE_REF' || key === 'ASSETS'){ block = null; }
      else if (key === 'ANNOTATIONS' || key === 'CONNECTORS'){
        block = 'marks';
        m.inConnectors = key === 'CONNECTORS';
        // one-line form: "ANNOTATIONS: dashed-circle x=.., y=..; cross_out on=VISUAL_2"
        for (const part of rest.split(/\s*;\s*/)){
          const mk = part.match(MARK_KIND);
          if (mk) m.marks.push({ kind: mk[1].toLowerCase().replace(/[\s_]+/g, '-'), ...parseKV(mk[2]) });
        }
      }
      else if (key === 'CONTINUE_FROM'){ block = null; const kv = parseKV(rest); m.continueFrom = { ...kv, slide: parseInt(kv.slide || rest, 10) }; }
      else if (key === 'CALLBACK'){ block = null; m.callbacks.push(parseKV(rest)); }
      else if (key === 'SECTION_HUB'){ block = null; m.hub = { ...parseKV(rest), raw: rest }; }
      else if (key === 'PERSISTENT_ANCHOR'){ block = null; m.anchor = { ...parseKV(rest), raw: rest }; }
      else if (f[2] && /\bx\s*=/.test(rest) && /\bw\s*=/.test(rest)){
        // "VISUAL_1: slot=1, shape=oval, border=white, x=43%, y=20%, w=46%, h=56%, z=1"
        const kv = parseKV(rest);
        const n2 = +f[2];
        m.zones['visual_' + n2] = { x: Math.round(bundlePct(kv.x, BUNDLE_W)), y: Math.round(bundlePct(kv.y, BUNDLE_H)),
          w: Math.round(bundlePct(kv.w, BUNDLE_W)), h: Math.round(bundlePct(kv.h, BUNDLE_H)), attrs: kv };
        if (block !== 'zones') block = 'zones';
      }
      else if (f[2]){ block = null; m.visuals[+f[2]] = rest; }
      else if (f[3]){ block = null; m.labels[+f[3]] = rest; }
      continue;                       // keep these lines out of the outline itself
    }
    // indented continuation lines of a ZONES / TEXT_SCALE block
    const looksZone = /-?[\d.]+\s*%?\s*,\s*(?:y\s*=\s*)?-?[\d.]+\s*%?\s*,\s*(?:w\s*=\s*)?[\d.]+\s*%?\s*,\s*(?:h\s*=\s*)?[\d.]+/i.test(line);
    const looksScale = /^\s*[-*•]?\s*[A-Za-z][\w-]*\s*[:=]?\s*[\d.]+\s*(pt|px)\b/i.test(line);
    if (block && num != null && line.trim() && ((block === 'zones' && looksZone) || (block === 'scale' && looksScale)
        || (!OUTLINE_FIELD.test(line) && !/^\s*(?:slide\s*)?\d+\s*[.):]/i.test(line)))){
      if (block === 'zones') readZones(line, meta[num].zones);
      else if (block === 'scale') readScale(line, meta[num].scale);
      continue;
    }
    block = null;
    // click order on points and the bottom line: "- Point text {click=1}"
    let ln = line;
    if (num != null){
      if (/^\s*(POINTS|BULLETS|CONTENT)\s*:/i.test(ln)) inPoints = true;
      else if (OUTLINE_FIELD.test(ln)) inPoints = false;
      const ck = ln.match(CLICK_TAG);
      const isPoint = inPoints && /^\s*[-*•]\s+/.test(ln);
      if (ck){
        const n = +(ck[1] || ck[2] || ck[3] || ck[4]);
        ln = ln.replace(CLICK_TAG, '');
        const m = meta[num] || (meta[num] = newBundleMeta());
        if (isPoint) m.pointClicks[pointIdx] = n;
        else if (/^\s*(CALLOUT|HIGHLIGHT)\s*:/i.test(ln)) m.calloutClick = n;
      }
      if (isPoint) pointIdx++;
    }
    out.push(ln);
  }
  return { outline: out.join('\n'), meta, lecture };
}
function bundleKey(k){
  k = String(k).toLowerCase().replace(/[\s-]+/g, '_');
  let m;
  if ((m = k.match(/^(?:visual|image|img|photo|figure)_?(\d+)$/))) return 'visual_' + m[1];
  if ((m = k.match(/^label_?(\d+)$/))) return 'label_' + m[1];
  if (/^(headline|heading|title)$/.test(k)) return 'headline';
  if (/^(callout|bottom(_line)?|takeaway|subtitle|question)$/.test(k)) return 'callout';
  if (/^(points?|bullets?|body|text|list)$/.test(k)) return 'points';
  if (/^(labels?)$/.test(k)) return 'labels';
  if (/^(say|pronunciation)$/.test(k)) return 'say';
  if (/^(etym|etymology_line|word_roots)$/.test(k)) return 'etym';
  if (/^(roots?|etymology)$/.test(k)) return 'roots';
  return k;
}
function readZones(text, into){
  const re = /([A-Za-z][\w-]*)\s*[:=]?\s*\(?\s*(?:x\s*=\s*)?(-?[\d.]+)\s*%?\s*,\s*(?:y\s*=\s*)?(-?[\d.]+)\s*%?\s*,\s*(?:w\s*=\s*)?([\d.]+)\s*%?\s*,\s*(?:h\s*=\s*)?([\d.]+)\s*%?\s*\)?/gi;
  const hits = [];
  let m;
  while ((m = re.exec(text))) hits.push({ m, end: re.lastIndex });
  hits.forEach((hit, i) => {
    const m = hit.m;
    const [x, y, w, h] = [m[2], m[3], m[4], m[5]].map(Number);
    const tail = text.slice(hit.end, i + 1 < hits.length ? hits[i + 1].m.index : text.length).split('|')[0];
    const attrs = parseKV(tail);
    into[bundleKey(m[1])] = { x: Math.round(x / 100 * BUNDLE_W), y: Math.round(y / 100 * BUNDLE_H),
      w: Math.round(w / 100 * BUNDLE_W), h: Math.round(h / 100 * BUNDLE_H), ...(Object.keys(attrs).length ? { attrs } : {}) };
  });
}
function readScale(text, into){
  for (const part of String(text).split(/\s*[|;]\s*|,\s*(?=[A-Za-z][\w-]*\s*[:=]?\s*[\d.]+\s*(?:pt|px))/)){
    const m = part.match(/^\s*[-*•]?\s*([A-Za-z][\w-]*)\s*[:=]?\s*([\d.]+)\s*(pt|px)?\b(.*)$/i);
    if (!m) continue;
    const size = parseFloat(m[2]);
    if (!size) continue;
    const px = Math.round((m[3] || 'pt').toLowerCase() === 'px' ? size : size * PT_PX);
    const words = m[4].toLowerCase();
    let weight = null;
    for (const [w, v] of Object.entries(WEIGHTS)) if (new RegExp('\\b' + w + '\\b').test(words)) weight = Math.max(weight || 0, v);
    const num = words.match(/\b([1-9]00)\b/);
    if (num) weight = +num[1];
    into[bundleKey(m[1])] = { fs: px, weight, italic: /\bitalic\b/.test(words) };
  }
}

/* zones, text sizes and point placement onto one slide. The theme (colours, fonts,
   backgrounds) stays LectureFlow's own; the bundle sets position, size and weight. */
const NUMBERED_PLACEMENTS = ['open-numbered-statement', 'clean-numbered-list', 'numbered-list', 'numbered-statement'];
function applyBundleSlide(s, m){
  const z = m.zones, sc = m.scale, place = m.placement;
  s.bundle = { zones: z, placement: place, visuals: m.visuals };
  s.boxes = s.boxes || {};
  const box = (key, r, t) => {
    if (!r && !t) return;
    // keep text clear of the slide number in the corner
    if (r && r.x < 80) r = { ...r, w: r.w - (80 - r.x), x: 80 };
    s.boxes[key] = { ...(s.boxes[key] || {}), ...(r ? { x: r.x, y: r.y, w: r.w } : {}),
      ...(t ? { fs: t.fs } : {}), ...(t && t.weight ? { weight: t.weight } : {}), ...(t && t.italic ? { italic: true } : {}) };
  };
  const visualOnly = place === 'visual-only' || place === 'integrated-in-diagram';
  (s.annotations || []).forEach((a, i) => { if (m.pointClicks && m.pointClicks[i] != null) a.click = m.pointClicks[i]; });
  if (m.calloutClick != null) s.calloutClick = m.calloutClick;
  if (s.type === 'roadmap') s.roadmapStops = (s.annotations || []).map(a => stripFill((a.full && a.full.trim()) || a.text));
  if (s.type === 'takeaway' && place === 'spatial-blocks' && m.blocks.length){
    // a quiz or wrap-up laid out in text blocks: placed like any bundle slide, keeping its dark look
    s.type = 'content'; s.theme = 'dark'; s.fromTakeaway = true;
  }
  const numbered = s.type === 'takeaway' || NUMBERED_PLACEMENTS.includes(place) || (s.type === 'content' && s.layout === 'statement');
  if (s.type === 'roadmap' && visualOnly){
    // the bundle's own roadmap picture replaces LectureFlow's drawn one
    s.type = 'content';
    s.bundleRoadmap = true;
  }
  if (s.type === 'content'){
    if (place === 'centered-hero-question' || s.layout === 'quote') s.layout = 'quote';
    else if (!numbered && Object.keys(z).length) s.layout = 'notes';   // the bundle places everything itself
    if (!s.figure && m.visuals[1]) s.figure = m.visuals[1];
  }
  // title and takeaway slides keep LectureFlow's own arrangement (their decorations are placed
  // around it); the bundle's text sizes still apply
  const fixedLayout = s.type === 'title' || s.type === 'takeaway' || s.type === 'section';
  box('headline', fixedLayout ? null : z.headline, sc.headline);
  box('callout', fixedLayout ? null : z.callout, sc.callout);
  // ETYM is one band for the pronunciation and the word roots: SAY on top, ROOTS under it
  if (z.etym){
    const sayFs = (sc.say && sc.say.fs) || 21;
    if (s.say){ box('say', z.etym, sc.say); s.boxes.say.align = 'left'; }
    if (s.roots) box('roots', { x: z.etym.x, y: z.etym.y + (s.say ? Math.round(sayFs * 1.35) : 0), w: z.etym.w }, sc.roots);
  } else { box('say', z.say, sc.say); box('roots', z.roots, sc.roots); }

  const anns = s.annotations || [];
  if (place === 'spatial-blocks' && m.blocks.length){
    // each TEXT_BLOCK sits in its own box; the POINTS stay in the speaker notes
    s.blocks = m.blocks.map(b => bundleBlock(b, s));
    if (anns.length){
      const pts = anns.map(a => stripFill((a.full && a.full.trim()) || a.text)).join('; ');
      s.notes = (s.notes ? s.notes.replace(/\s+$/, '') + '\n' : '') + 'Points: ' + pts;
    }
    s.annotations = [];
    if (s.type === 'title') s.outcomesInBlocks = true;
    return;
  }
  if (visualOnly){
    // the points are drawn into the visual: no separate boxes, keep them for the speaker
    if (anns.length){
      const pts = anns.map(a => stripFill((a.full && a.full.trim()) || a.text)).join('; ');
      s.notes = (s.notes ? s.notes.replace(/\s+$/, '') + '\n' : '') + (place === 'visual-only' ? 'Shown in the visual: ' : 'Labelled in the diagram: ') + pts;
    }
    s.annotations = [];
    return;
  }
  if (numbered || s.type === 'title') return;     // LectureFlow's numbered rows / title layout handle these
  if (place === 'label-under-each-slot'){
    // POINT N ("Label | what it shows") is the label under VISUAL_N; LABEL_N wins if given
    const t = sc.labels || sc.label_1 || sc.points || { fs: 25, weight: 700 };
    anns.forEach((a, i) => {
      const n = i + 1, vz = z['visual_' + n], lz = z['label_' + n];
      if (m.labels[n]) a.text = a.full = m.labels[n];
      else if (a.full && a.full.includes('|')) a.text = a.full = a.full.split('|')[0].trim();
      else if (a.text && a.text.includes('|')) a.text = a.text.split('|')[0].trim();
      if (m.visuals[n] && !a.subject) a.subject = m.visuals[n];
      const r = lz || (vz ? { x: vz.x, y: vz.y + vz.h + 8, w: vz.w } : null);
      if (r) Object.assign(a, { x: r.x, y: r.y, w: r.w, align: 'center' });
      a.fs = t.fs; if (t.weight) a.weight = t.weight;
    });
    return;
  }
  // points inside their zone, at the listed size; wide-spaced-left keeps the right side open
  let pz = z.points;
  if (!pz && (place === 'wide-spaced-left' || place === 'board-notes')) pz = { x: 80, y: 176, w: 620, h: 400 };
  if (pz && anns.length){
    const t = sc.points;
    let fs = t ? t.fs : 28;
    const lineH = a => Math.max(1, Math.ceil(fillLen(annDisplayText(a)) / Math.max(8, Math.floor((pz.w - 10) / (fs * 0.55))))) * fs * 1.35;
    // spread the points down the zone (more air on wide-spaced slides), shrinking only if they can't fit
    let total = anns.reduce((n, a) => n + lineH(a), 0);
    while (fs > 16 && pz.h && total > pz.h * 0.92){ fs -= 1; total = anns.reduce((n, a) => n + lineH(a), 0); }
    const free = pz.h ? Math.max(0, pz.h - total) : fs * anns.length;
    const gap = Math.min(fs * (place === 'wide-spaced-left' ? 1.6 : 1.1), anns.length > 1 ? free / (anns.length - 1) : 0);
    let y = pz.y;
    anns.forEach(a => {
      Object.assign(a, { x: pz.x, y: Math.round(y), w: pz.w, fs });
      if (t && t.weight) a.weight = t.weight;
      if (t && t.italic) a.italic = true;
      y += lineH(a) + gap;
    });
  } else if (sc.points){
    anns.forEach(a => { a.fs = sc.points.fs; if (sc.points.weight) a.weight = sc.points.weight; });
  }
}

/* What is on a picture, and what a cut-out did to it: paper = share that is plain white, clear =
   share already see-through, lost = share of the drawn part the cut-out erased, visible = share left. */
async function cutReport(src, cut){
  const a = await loadForPixels(src), k = Math.min(1, 320 / Math.max(a.naturalWidth, 1));
  const w = Math.max(1, Math.round(a.naturalWidth * k)), h = Math.max(1, Math.round(a.naturalHeight * k));
  const px = img => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d'); x.drawImage(img, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; };
  const A = px(a), B = cut ? px(await loadForPixels(cut)) : null;
  let paper = 0, clear = 0, ink = 0, lost = 0, visible = 0;
  for (let i = 0; i < A.length; i += 4){
    if (B && B[i + 3] > 128) visible++;
    if (A[i + 3] < 100){ clear++; continue; }
    const mn = Math.min(A[i], A[i + 1], A[i + 2]), sat = Math.max(A[i], A[i + 1], A[i + 2]) - mn;
    if (mn >= 238 && sat < 14) paper++;
    else if (mn < 215 || sat > 30){ ink++; if (B && B[i + 3] < 150) lost++; }
  }
  const n = w * h;
  return { paper: paper / n, clear: clear / n, lost: ink ? lost / ink : 0, visible: visible / n };
}
const onPaper = r => r.paper >= 0.08 || r.clear >= 0.03;      // a printed figure, not a full-frame photo
/* take away only the white paper around a figure: labels, thin lines and photo panels all stay.
   Returns null when there is no white reaching the edge (a figure in its own frame). */
async function paperCutout(src){
  const img = await loadForPixels(src), k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
  const id = ctx.getImageData(0, 0, w, h), d = id.data, seen = new Uint8Array(w * h), stack = [];
  const low = i => Math.min(d[i], d[i + 1], d[i + 2]), sat = i => Math.max(d[i], d[i + 1], d[i + 2]) - low(i);
  const go = p => { if (!seen[p] && low(p * 4) >= 236 && sat(p * 4) < 18){ seen[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++){ go(x); go((h - 1) * w + x); }
  for (let y = 0; y < h; y++){ go(y * w); go(y * w + w - 1); }
  let n = 0;
  while (stack.length){
    const q = stack.pop(), x = q % w; n++;
    if (x > 0) go(q - 1); if (x < w - 1) go(q + 1); if (q >= w) go(q - w); if (q < w * (h - 1)) go(q + w);
  }
  if (n < w * h * 0.01) return null;
  for (let q = 0; q < w * h; q++){
    if (seen[q]){ d[q * 4 + 3] = 0; continue; }
    // soften the pale rim next to the paper, so no white fringe shows
    const x = q % w, i = q * 4, m = low(i);
    if (m > 205 && sat(i) < 24 && ((x > 0 && seen[q - 1]) || (x < w - 1 && seen[q + 1]) || (q >= w && seen[q - w]) || (q < w * (h - 1) && seen[q + w])))
      d[i + 3] = Math.round(255 * (255 - m) / 50);
  }
  ctx.putImageData(id, 0, 0);
  return cv.toDataURL('image/png');
}
/* the see-through version of a figure that nobody asked to have its background removed:
   { cut } (null = show the picture whole), or null when it's a photo */
async function figureCut(src){
  const r = await cutReport(src);
  if (!onPaper(r)) return null;
  return { cut: r.clear >= 0.03 ? src : await paperCutout(src) };
}
/* bundle figures whose cut-out erased part of them (made before figures were handled gently) */
const badCuts = new Map(), cutChecked = new Set();     // image id → the damaged cut-out
async function findBadCuts(deck){
  let found = false;
  for (const s of (deck && deck.slides) || []) for (const im of s.images || []){
    if (!im.cutout || !im.cutSrc || !im.bundleSlot || im.paperCut || im.cutSrc === im.src || cutChecked.has(im.id + im.cutSrc.length)) continue;
    const z = s.bundle && s.bundle.zones && s.bundle.zones['visual_' + im.bundleSlot];
    if (!z || String((z.attrs || {}).shape || '').toLowerCase() !== 'cutout') continue;
    cutChecked.add(im.id + im.cutSrc.length);
    try { const r = await cutReport(im.src, im.cutSrc); if (r.visible < 0.03 || (!im.cutAsked && onPaper(r) && r.lost > 0.03)){ badCuts.set(im.id, im.cutSrc); found = true; } } catch (e){}
  }
  return found;
}
const damaged = deck => ((deck && deck.slides) || []).flatMap(s => (s.images || []).filter(im => im.cutout && badCuts.get(im.id) === im.cutSrc));
async function repairCuts(deck){
  let n = 0;
  for (const im of damaged(deck)){
    let f = null;
    try { f = await figureCut(im.src); } catch (e){ continue; }
    const cut = f && f.cut;
    im.cutout = !!cut; im.cutSrc = cut || null; im.paperCut = true;
    delete im.graphic;                              // measured again for the new picture
    n++;
  }
  return n;
}

/* a solid background flood-filled away from the four corners (the fallback when
   the regular cut-out tools can't help) */
function cornerFloodCutout(src, tol = 38){
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth, h = img.naturalHeight;
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0);
        const id = ctx.getImageData(0, 0, w, h), d = id.data;
        const seen = new Uint8Array(w * h), stack = [];
        const near = (i, r, g, b) => Math.abs(d[i] - r) + Math.abs(d[i + 1] - g) + Math.abs(d[i + 2] - b) <= tol * 3;
        for (const [cx, cy] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]){
          const i0 = (cy * w + cx) * 4, r = d[i0], g = d[i0 + 1], b = d[i0 + 2];
          stack.push(cy * w + cx);
          while (stack.length){
            const p = stack.pop();
            if (seen[p]) continue;
            const i = p * 4;
            if (!near(i, r, g, b)) continue;
            seen[p] = 1; d[i + 3] = 0;
            const x = p % w, y = (p - x) / w;
            if (x > 0) stack.push(p - 1); if (x < w - 1) stack.push(p + 1);
            if (y > 0) stack.push(p - w); if (y < h - 1) stack.push(p + w);
          }
        }
        ctx.putImageData(id, 0, 0);
        resolve(cv.toDataURL('image/png'));
      } catch (e){ reject(e); }
    };
    img.onerror = () => reject(new Error('image failed to load'));
    img.src = src;
  });
}

/* Wikimedia only serves thumbnails at its standard widths (an 800px thumb is refused with
   a 400), and rate-limits full-size originals. So for a Wikimedia link try standard-width
   thumbnails first, then the original. Other links are tried as given. */
const WIKI_WIDTHS = [960, 500, 1280];
const WIKI_URL = /^https?:\/\/upload\.wikimedia\.org\/wikipedia\/([^/]+)\/(?:thumb\/)?([0-9a-f])\/([0-9a-f]{2})\/([^/?#]+)/i;
/* what Wikimedia's catalogue says about each linked file: { missing } or { url, w }.
   One request covers a whole bundle; if it can't be reached, links are simply tried as before. */
const wikiFacts = new Map();
const wikiFile = url => { const m = WIKI_URL.exec(url || ''); if (!m || m[1] !== 'commons') return null; try { return decodeURIComponent(m[4]).replace(/_/g, ' '); } catch (e){ return null; } };
async function lookUpWiki(urls){
  const want = [...new Set(urls.map(wikiFile))].filter(f => f && !f.includes('|') && !wikiFacts.has(f));
  for (let i = 0; i < want.length; i += 40){
    const part = want.slice(i, i + 40);
    const api = 'https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url%7Csize&redirects=1&format=json&formatversion=2&origin=*&titles='
      + encodeURIComponent(part.map(f => 'File:' + f).join('|'));
    let q = null;
    for (let go = 0; go < 2 && !q; go++){
      if (go) await sleepMs(2500);
      try { q = (await getJSON(api, {}, 8000)).query; } catch (e){}
    }
    if (!q || !q.pages) return;
    const step = (list, t) => { const r = (list || []).find(x => x.from === t); return r ? r.to : t; };
    for (const f of part){
      const title = step(q.redirects, step(q.normalized, 'File:' + f)), pg = q.pages.find(x => x.title === title);
      const ii = pg && pg.imageinfo && pg.imageinfo[0];
      if (ii && ii.url) wikiFacts.set(f, { url: ii.url, w: ii.width });
      else if (pg && pg.missing === true && !pg.known) wikiFacts.set(f, { missing: true });
    }
  }
}
function bundleUrlCandidates(url){
  const fact = wikiFacts.get(wikiFile(url));
  const m = WIKI_URL.exec((fact && fact.url) || url || '');      // a renamed file is fetched from its new address
  if (!m) return [url];
  const [, proj, a, ab, file] = m;
  const base = `https://upload.wikimedia.org/wikipedia/${proj}`;
  const svg = /\.svg$/i.test(file);
  // a small picture has no 960px copy: take the picture itself
  if (fact && fact.w && fact.w <= 960 && !svg) return [`${base}/${a}/${ab}/${file}`, ...(fact.w > 500 ? [`${base}/thumb/${a}/${ab}/${file}/500px-${file}`] : [])];
  const thumbs = WIKI_WIDTHS.map(w => `${base}/thumb/${a}/${ab}/${file}/${w}px-${file}${svg ? '.png' : ''}`);
  return [...new Set([...thumbs, `${base}/${a}/${ab}/${file}`])];
}
const sleepMs = ms => new Promise(r => setTimeout(r, ms));
/* true when a cut-out's visible pixels are mostly near-white (it would disappear on a light slide) */
function cutoutIsPale(src){
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const W = 96, H = Math.max(1, Math.round(96 * img.naturalHeight / img.naturalWidth));
        const c = document.createElement('canvas'); c.width = W; c.height = H;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0, W, H);
        const d = x.getImageData(0, 0, W, H).data;
        let n = 0, pale = 0;
        for (let i = 0; i < d.length; i += 4){
          if (d[i + 3] < 128) continue;
          n++;
          if ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255 > 0.8) pale++;
        }
        resolve(n > 0 && pale / n > 0.55);
      } catch (e){ resolve(false); }
    };
    img.onerror = () => resolve(false);
    img.src = src;
  });
}
/* fetch a picture into a data: URL. Wikimedia: a refused width (400/404) moves on to the
   next width; "too many requests" (429) waits and tries the same link again, so a busy
   moment doesn't turn into a burst of extra requests. Other sites: direct, then the proxy. */
async function urlToDataURL(u){
  const res = await fetch(u);
  if (!res.ok){
    const e = new Error('http ' + res.status); e.status = res.status;
    // the image proxy says 404 whatever went wrong; the picture site's own answer is in its message
    if (/images\.weserv\.nl/.test(u)) try { e.inner = +(/returned error: (\d+)/.exec(await res.text()) || [])[1] || 0; } catch (x){}
    throw e;
  }
  const blob = await res.blob();
  if (!/^image\//.test(blob.type) && blob.size < 2000) throw new Error('not an image');
  const raw = await blobToDataURL(blob);
  try { return await shrinkImage(raw); } catch (e){ return raw; }
}
let wikiBusy = false;   // set once Wikimedia says "too many requests": go through the proxy first after that
async function fetchBundlePicture(url, outFmt){
  const proxy = u => 'https://images.weserv.nl/?url=' + encodeURIComponent(u.replace(/^https?:\/\//i, '')) + outFmt;
  const wiki = /upload\.wikimedia\.org/i.test(url);
  const t0 = Date.now();
  for (const u of bundleUrlCandidates(url)){
    if (Date.now() - t0 > 20000) break;      // never hold the import up for long on one picture
    const order = wiki && wikiBusy ? [proxy(u), u] : [u, proxy(u)];
    let refused = false;
    for (const v of order){
      try { return await urlToDataURL(v); }
      catch (e){
        if (e.status === 429 && wiki) wikiBusy = true;
        const said = v === u ? e.status : e.inner;
        if (wiki && (said === 400 || said === 404)){ refused = true; break; }  // width not offered
      }
    }
    if (!wiki) break;
    if (!refused){
      // both routes failed without a clear "not offered": wait a moment and try the proxy once more
      await sleepMs(1500);
      try { return await urlToDataURL(proxy(u)); } catch (e){}
      break;
    }
  }
  return null;
}

/* a TEXT_BLOCK: its box in slide pixels, sizes in px, style, accent, optional leader line */
const BLOCK_STYLES = ['open', 'left-rule', 'stat', 'step', 'strike'];
function bundleBlock(b, s){
  const px = v => v == null ? null : Math.round(parseFloat(v) * (/px/i.test(v) ? 1 : PT_PX));
  const style = BLOCK_STYLES.includes(String(b.style || '').toLowerCase()) ? String(b.style).toLowerCase() : 'open';
  const pm = /^\s*(?:VISUAL_?)?(\d+)\s*\(\s*([\d.]+)\s*%?\s*,\s*([\d.]+)\s*%?\s*\)/i.exec(b.pointer_to || '');
  return {
    id: uid(), ref: b.id || '', style,
    x: Math.round(bundlePct(b.x, BUNDLE_W)), y: Math.round(bundlePct(b.y, BUNDLE_H)),
    w: Math.round(bundlePct(b.w, BUNDLE_W)), h: b.h != null ? Math.round(bundlePct(b.h, BUNDLE_H)) : null,
    headline: b.headline || '', body: b.body || '',
    hfs: px(b.size) || (style === 'stat' ? 46 : 30), bfs: px(b.body_size) || 24,
    accent: String(b.accent || (style === 'strike' ? 'muted' : 'navy')).toLowerCase(),
    align: /^(left|center|right)$/i.test(b.align || '') ? b.align.toLowerCase() : 'left',
    click: b.click ? +b.click : null,
    pointer: pm ? { slot: +pm[1], px: +pm[2], py: +pm[3] } : null
  };
}
/* about how tall a block's text runs (its box may be taller than the words) */
function blockTextH(b){
  const pad = 0;
  const lines = (t, fs) => t ? Math.max(1, Math.ceil(stripFill(t).length * fs * 0.52 / Math.max(40, b.w - pad))) : 0;
  return Math.round(lines(b.headline, b.hfs) * b.hfs * (b.style === 'stat' ? 1.1 : 1.16) + (b.body ? lines(b.body, b.bfs) * b.bfs * 1.32 + 6 : 0));
}
/* a block's leader line: from the nearest edge of the block to its point inside the picture */
function blockPointerLine(b){
  if (!b.pointer || b.pointer.x == null) return null;
  const h = b.h || 80, P = b.pointer;
  let x = Math.max(b.x, Math.min(P.x, b.x + b.w)), y = Math.max(b.y, Math.min(P.y, b.y + h));
  const dx = P.x - x, dy = P.y - y, L = Math.hypot(dx, dy);
  if (L < 12) return null;
  x += dx / L * 8; y += dy / L * 8;   // a small gap off the text
  return { x1: Math.round(x), y1: Math.round(y), x2: Math.round(P.x), y2: Math.round(P.y) };
}
/* a plain column of text blocks (or a set of numbered ones) is set like a page of text: lined
   up with the slide title, one size throughout, evenly spaced and as large as the room allows.
   Runs once, when a bundle or a saved deck is opened, and only writes positions and sizes, so
   anything moved by hand afterwards stays put. Blocks arranged around a picture are left alone. */
let _blkCtx = null;
function blockLines(text, fs, w, serif, bold){
  if (!text) return 0;
  _blkCtx = _blkCtx || document.createElement('canvas').getContext('2d');
  const plain = mathToPlainText(stripFill(text));
  // blanks are padded for handwriting (see setMathContent)
  let extra = 0;
  if (hasFill(text)) for (const m of text.matchAll(FILL_RE)) extra += m[1].length * 0.2 * fs;
  const f = serif ? "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,'Times New Roman',serif" : "ui-sans-serif,system-ui,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  _blkCtx.font = `${bold ? 700 : 400} ${fs}px ${f}`;
  const width = t => _blkCtx.measureText(t).width + 1;
  let n = 1, cur = '';
  for (const word of plain.split(/\s+/)){
    const next = cur ? cur + ' ' + word : word;
    if (cur && width(next) > w){ n++; cur = word; } else cur = next;
  }
  return extra ? Math.max(n, Math.ceil((width(plain) + extra) / (w * 0.95))) : n;
}
/* sizes and heights for a set of blocks at scale f, wrapped to width W */
function fitBlocks(bl, W, f, steps){
  return bl.map(b => {
    if (steps){
      const hfs = Math.round(33 * f), t = BLOCK_STEP_RE.exec(b.headline)[2];
      if (!t){ const bfs = Math.round(29 * f); return { hfs, bfs, h: Math.round(Math.max(hfs * 1.35, blockLines(b.body, bfs, W - Math.round(hfs * 1.55), false, false) * bfs * 1.32)) }; }
      return { hfs, bfs: b.bfs, h: Math.round(Math.max(1.35, blockLines(t, hfs, W - Math.round(hfs * 1.55), true, false) * 1.2) * hfs) };
    }
    const ex = isExampleBlock(b), hfs = Math.round((ex ? 22 : 30) * f), bfs = Math.round((ex ? 22 : 21.5) * f);
    if (ex) return { hfs: bfs, bfs, h: Math.round(blockLines('Example: ' + b.body, bfs, W, true, false) * bfs * 1.32) };
    const stat = b.style === 'stat', sm = b.style === 'step' && BLOCK_STEP_RE.exec(b.headline), ind = sm && sm[2] ? Math.round(hfs * 1.55) : 0;
    return { hfs, bfs, h: Math.round((b.headline ? blockLines(b.headline, hfs * (stat ? 1.12 : 1), W - ind, true, true) * hfs * 1.14 + (stat ? hfs * 0.36 : sm ? hfs * 0.25 : 0) : 0)
      + (b.body ? blockLines(b.body, bfs, W - ind, false, false) * bfs * 1.32 + 3 : 0)) };
  });
}
function flowBlocks(s){
  const bl = s.blocks || [];
  if (s.blocksFlowed || !bl.length) return;
  s.blocksFlowed = true;
  if (s.type === 'title'){
    // short lines under a centred title read best centred too
    bl.forEach(b => { b.align = 'center'; });
    return;
  }
  if (bl.length < 3 || bl.some(b => b.align !== 'left' || b.w == null || b.h == null)) return;
  const steps = bl.every(b => isBareStep(b) || (b.style === 'step' && !b.body && /^\s*\d{1,3}[.)]?\s+\S/.test(b.headline)));
  const x0 = Math.min(...bl.map(b => b.x)), y0 = Math.min(...bl.map(b => b.y));
  if (!steps && bl.some(b => Math.abs(b.x - x0) > 6 || Math.abs(b.w - bl[0].w) > 12 || b.style === 'strike' || (b.style === 'step' && !b.headline.trim()))) return;
  const box = k => (s.boxes && s.boxes[k] && !s.boxes[k].hidden) ? s.boxes[k] : {};
  const hb = box('headline'), hx = hb.x != null ? hb.x : 80;
  const x = Math.abs(x0 - hx) <= 64 ? hx : x0;
  const headEnd = s.headline ? (hb.y != null ? hb.y : 46) + blockLines(s.headline, hb.fs || 45, hb.w || 1100, true, true) * (hb.fs || 45) * 1.12 : 40;
  const under = k => box(k).y != null && s[k] ? box(k).y + (box(k).fs || 20) * 1.35 + 14 : 0;   // pronunciation, word roots
  const top = Math.max(y0, Math.round(headEnd + 20), Math.round(under('say')), Math.round(under('roots')));
  let right = Math.max(...bl.map(b => b.x + b.w)), bot = s.callout ? (box('callout').y != null ? box('callout').y : 600) - 24 : 640;
  const oldBot = Math.max(...bl.map(b => b.y + b.h));
  // whatever else sits on the slide keeps its room
  const rects = [...s.images, ...(s.rings || []), ...(s.marks || []).filter(m => m.w != null)].map(r => ({ x: r.x, y: r.y, w: r.w, h: r.h }));
  (s.marks || []).filter(m => m.x1 != null).concat((s.arrows || []).filter(a => a.x1 != null)).forEach(m =>
    rects.push({ x: Math.min(m.x1, m.x2), y: Math.min(m.y1, m.y2), w: Math.abs(m.x2 - m.x1), h: Math.abs(m.y2 - m.y1) }));
  (s.texts || []).forEach(t => rects.push({ x: t.x, y: t.y, w: t.w || Math.min(500, String(t.text || '').length * (t.fs || 32) * 0.55), h: (t.fs || 32) * 1.4 }));
  for (const r of rects){
    if (r.x == null || r.y == null || r.y + r.h <= top || r.y >= bot || r.x >= right + 30 || r.x + r.w <= x) continue;
    if (r.y >= oldBot - 10){ bot = Math.min(bot, r.y - 16); continue; }
    if (r.x > x + (right - x) * 0.75){ right = Math.min(right, r.x - 30); continue; }
    return;                                  // something is placed among the text: leave it as arranged
  }
  const W = Math.round(right - x), H = bot - top, n = bl.length, minGap = 15;
  if (W < 260 || H < 160) return;
  const fit = f => fitBlocks(bl, W, f, steps);
  let f = 1.12, g = fit(f);
  const sum = a => a.reduce((t, r) => t + r.h, 0);
  while (sum(g) + minGap * (n - 1) > H && f > 0.62) g = fit(f -= 0.02);
  if (sum(g) + 8 * (n - 1) > H) return;      // too much text to set this way
  const gap = Math.min((H - sum(g)) / (n - 1), steps ? 34 : 30);
  const order = steps ? [...bl].sort((a, b) => parseInt(a.headline) - parseInt(b.headline)) : [...bl].sort((a, b) => a.y - b.y);
  let y = top;
  for (const b of order){
    const r = g[bl.indexOf(b)];
    Object.assign(b, { x, y: Math.round(y), w: W, h: r.h, hfs: r.hfs, bfs: r.bfs, flowed: true });
    y += r.h + gap;
  }
}
/* ---- arrangements: the same slide, set another way ----
   A bundle's fact slides usually all ask for "points left, picture right". These re-set a slide
   without touching a word: 'flip' (picture on the left; a photo runs edge to edge) and 'top' (a photo
   strip across the top, facts in two columns). Nothing here runs unless the teacher asks for it.
   The slide's own positions are kept (s.arr.boxes, s.arr.img, and .o0 on each block, label and
   picture), so 'original' is always a way back. */
const ARRANGE_NAMES = { original: 'Original', flip: 'Flipped', top: 'Photo across the top', chart: 'Chart first', circle: 'Big circle', idea: 'Big idea panel', center: 'Center stage', slant: 'Slanted edge', path: 'Story path' };
const ARRANGE_ICONS = { original: 'figureRight', flip: 'figureLeft', top: 'bandTop', chart: 'arrChart', circle: 'arrCircle', idea: 'arrIdea', center: 'arrCenter', slant: 'arrSlant', path: 'arrPath' };
const CHART_KINDS = ['original', 'flip', 'chart'], SHAPES = { circle: 'circle', slant: 'slant', center: 'pill' };
/* a shaped photo's outline inside its own w×h box, drawn in by `i` (the coloured rim is the gap between 0 and i).
   The same path clips it on screen and cuts it out for PowerPoint. */
function shapePath(kind, w, h, i = 0, dx = 0, dy = 0){
  const n = v => +v.toFixed(1);
  if (kind === 'slant') return `M${n(dx)} ${n(dy)}H${n(dx + w - i)}L${n(dx + w * SLANT_K - i)} ${n(dy + h)}H${n(dx)}Z`;
  if (kind === 'circle'){ const R = h * CIRCLE_K, r = R - i; return `M${n(dx + i)} ${n(dy + h / 2)}a${n(r)} ${n(r)} 0 1 1 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 1 ${n(-2 * r)} 0Z`; }
  const r = Math.min(w, h) / 2 - i, W = w - 2 * i - 2 * r, H = h - 2 * i - 2 * r, a = `a${n(r)} ${n(r)} 0 0 1 `;
  return `M${n(dx + i + r)} ${n(dy + i)}h${n(W)}${a}${n(r)} ${n(r)}v${n(H)}${a}${n(-r)} ${n(r)}h${n(-W)}${a}${n(-r)} ${n(-r)}v${n(-H)}${a}${n(r)} ${n(-r)}Z`;
}
const SLANT_K = 0.714, CIRCLE_K = 0.528;      // how far the slant leans in; the circle's radius against the slide's height
const shapeRim = im => im.shape === 'pill' ? 5 : 10;
const LOOK_BOX = ['align', 'color', 'weight', 'italic'];
const WRAP_NAMES = { original: 'Original', pictures: 'With pictures' };
const FLIP_W = 480, STRIP_H = 210;
const pickGeom = (o, keys) => { const r = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; };
const GEOM_BLOCK = ['x', 'y', 'w', 'h', 'hfs', 'bfs'], GEOM_IMG = ['x', 'y', 'w', 'h'], GEOM_TEXT = ['x', 'y'], LOOK_TEXT = ['x', 'y', 'bg', 'color'];
function putGeom(o, g, keys){ for (const k of keys){ if (g[k] === undefined) delete o[k]; else o[k] = g[k]; } }
const arrangeKind = s => (s.arr && s.arr.kind) || 'original';
const slideGeomSig = s => JSON.stringify([s.boxes && s.boxes.headline, s.boxes && s.boxes.callout,
  (s.blocks || []).map(b => pickGeom(b, GEOM_BLOCK)), (s.images || []).map(m => pickGeom(m, GEOM_IMG)), (s.texts || []).map(t => pickGeom(t, GEOM_TEXT))]);
function canArrange(s){
  if (!s || s.look || s.type !== 'content' || s.fromTakeaway || s.say || s.roots) return false;
  const bl = s.blocks || [], im = (s.images || [])[0];
  if (s.images.length !== 1 || im.draw || im.continued || im.callback || !im.src) return false;
  if ((s.arrows || []).length || (s.rings || []).length || (s.marks || []).length || (s.annotations || []).length) return false;
  if (bl.length < 3 || bl.some(b => b.pointer || !b.flowed || b.style === 'step')) return false;
  if (s.arr) return true;
  const over = t => t.x >= im.x - 40 && t.x <= im.x + im.w && t.y >= im.y - 30 && t.y <= im.y + im.h + 40;
  return bl.every(b => b.x === bl[0].x && b.w === bl[0].w) && im.x > bl[0].x && (s.texts || []).every(over);
}
/* has someone moved things by hand since the slide was set? (then the whole-lecture button skips it) */
function movedByHand(s){
  if (s.arr) return s.arr.sig !== slideGeomSig(s);
  const z = s.bundle && s.bundle.zones && s.bundle.zones.visual_1, im = s.images[0];
  if (z && im && (Math.abs(im.x + im.w / 2 - z.x - z.w / 2) > 6 || Math.abs(im.y + im.h / 2 - z.y - z.h / 2) > 6)) return true;
  const bl = [...s.blocks].sort((a, b) => a.y - b.y), gaps = bl.slice(1).map((b, i) => b.y - bl[i].y - bl[i].h);
  return Math.max(...gaps) - Math.min(...gaps) > 3;
}
function restoreArrangement(s){
  if (!s || !s.arr) return;
  s.boxes = { ...s.boxes };
  for (const k of ['headline', 'callout']){
    const now = { ...(s.boxes[k] || {}) }, was = s.arr.boxes[k] || {};
    putGeom(now, was, ['x', 'y', 'w', 'fs']);
    if (s.arr.look) putGeom(now, s.arr.look[k] || {}, LOOK_BOX);
    s.boxes[k] = now;
  }
  (s.blocks || []).forEach(b => { if (b.o0){ putGeom(b, b.o0, GEOM_BLOCK); if (b.o0.align) b.align = b.o0.align; delete b.o0; } });
  (s.texts || []).forEach(t => { if (t.o0){ putGeom(t, t.o0, LOOK_TEXT); delete t.o0; } });
  if (s.arr.kind === 'pictures'){ s.images = s.images.filter(m => !m.wrap); delete s.arr; return; }
  s.images.forEach((im, i) => {
    if (im.o0) putGeom(im, im.o0, GEOM_IMG);
    else if (i === 0) Object.assign(im, s.arr.img.oval ? pickGeom(s.arr.img, GEOM_IMG) : fitRect(im.w, im.h, s.arr.img));   // a picture swapped in since
    if (!im.o0 && i === 0 && s.arr.img.oval && !im.cutout) im.oval = true;
    delete im.o0; delete im.edge; delete im.focus; delete im.shape;
  });
  delete s.arr;
}
/* what a photo holds and where: its shape, and how its detail is spread across and down */
const _shots = new Map();
async function photoShot(im){
  const src = im.src, key = im.id + src.length + src.slice(-40);
  if (_shots.has(key)) return _shots.get(key);
  let r = null;
  try {
    const img = await loadForPixels(src), W = 96, H = Math.max(24, Math.round(96 * img.naturalHeight / img.naturalWidth));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d'); x.drawImage(img, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data, L = i => 0.3 * d[i * 4] + 0.6 * d[i * 4 + 1] + 0.1 * d[i * 4 + 2];
    const col = new Array(W).fill(0), row = new Array(H).fill(0);
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++){
      const k = j * W + i, e = Math.abs(L(k + 1) - L(k - 1)) + Math.abs(L(k + W) - L(k - W));
      const mid = 1.25 - 0.5 * Math.hypot(i / W - 0.5, j / H - 0.5);          // subjects tend to sit near the middle
      col[i] += e * mid; row[j] += e * mid;
    }
    r = { aspect: img.naturalWidth / img.naturalHeight, col, row };
  } catch (e) { return null; }
  _shots.set(key, r);
  return r;
}
/* the best crop of a photo into a w×h box: { focus 0-1 along the cropped side, kept: share of the detail inside } */
function bestCrop(shot, w, h){
  if (!shot) return { focus: 0.5, kept: 0 };
  const wide = shot.aspect > w / h, line = wide ? shot.col : shot.row;
  const n = Math.min(line.length, Math.max(1, Math.round(line.length * (wide ? w / h / shot.aspect : shot.aspect / (w / h)))));
  const total = line.reduce((a, b) => a + b, 0) || 1;
  let sum = line.slice(0, n).reduce((a, b) => a + b, 0), best = sum, at = 0;
  for (let i = n; i < line.length; i++){ sum += line[i] - line[i - n]; if (sum > best){ best = sum; at = i - n + 1; } }
  return { focus: line.length > n ? +(at / (line.length - n)).toFixed(2) : 0.5, kept: best / total };
}
const focusCss = im => { const f = im.focus != null ? im.focus : 0.5, p = Math.round(f * 100); return `${p}% ${p}%`; };   // only the cropped side moves
/* where everything goes in an arrangement, or null if the words would not fit at about their present size */
function planArrangement(s, kind){
  const im = s.images[0], chart = !!im.cutout, bl = [...s.blocks].sort((a, b) => a.y - b.y);
  const H0 = (s.boxes && s.boxes.headline) || {}, C0 = (s.boxes && s.boxes.callout) || {};
  const hfs0 = H0.fs || 45, cfs0 = C0.fs || 27, plain = bl.find(b => !isExampleBlock(b)) || bl[0];
  const f0 = plain.hfs / 30, fMin = Math.min(f0, Math.max(f0 * 0.9, 0.96));   // about 16pt on a 960-wide slide, or what it was
  const headFit = (w, lines, min) => { let fs = hfs0; while (fs > min && blockLines(s.headline, fs, w, true, true) > lines) fs--; return blockLines(s.headline, fs, w, true, true) <= lines ? fs : 0; };
  const callH = (w, fs) => s.callout ? Math.max(1, blockLines(s.callout, fs, w * 0.96, false, true)) * fs * 1.3 : 0;
  const out = { blocks: new Map() };
  const column = (x, W, top, bot) => {
    for (let f = Math.min(1.12, f0 * 1.06); f >= fMin - 0.001; f -= 0.01){
      const g = fitBlocks(bl, W, f, false), sum = g.reduce((t, r) => t + r.h, 0), gap = Math.min(30, (bot - top - sum) / (bl.length - 1));
      if (gap < 11) continue;
      let y = top;
      bl.forEach((b, i) => { out.blocks.set(b, { x, y: Math.round(y), w: W, ...g[i] }); y += g[i].h + gap; });
      return true;
    }
    return false;
  };
  if (kind === 'flip' && chart){
    // the title and closing line stay; the chart, whole, changes sides with the points
    const top = Math.min(...bl.map(b => b.y)), bot = s.callout ? (C0.y != null ? C0.y : 600) - 24 : 640;
    out.img = fitRect(im.w, im.h, { x: 64, y: top + 8, w: 440, h: Math.max(200, bot - top - 16) });
    return column(548, 668, top, bot) ? out : null;
  }
  const facts = bl.filter(b => !isExampleBlock(b)), ex = bl.filter(isExampleBlock), hy0 = H0.y != null ? H0.y : 46, cy0 = C0.y != null ? C0.y : 600;
  const stepF = fn => { for (let f = Math.min(1.12, f0 * 1.06); f >= fMin - 0.001; f -= 0.01) if (fn(f)) return out; return null; };
  const max = a => Math.max(0, ...a);
  if (kind === 'chart'){
    // the chart is the slide: large on the left, the facts in a grid beside it
    if (!chart || facts.length < 3 || facts.length > 4 || ex.length > 1) return null;
    const top = Math.round(hy0 + blockLines(s.headline, hfs0, H0.w || 1136, true, true) * hfs0 * 1.14 + 22), bot = s.callout ? cy0 - 22 : 645;
    return stepF(f => {
      const ge = fitBlocks(ex, 1120, f, false), eh = ex.length ? ge[0].h + 16 : 0, end = bot - eh;
      for (const [cols, x, W] of facts.length === 4 ? [[2, 668, 256], [2, 632, 276]] : [[1, 700, 520]]){
        const g = fitBlocks(facts, W, f, false), rows = [];
        if (cols === 2 && facts.some((b, i) => blockLines(b.headline, g[i].hfs * (b.style === 'stat' ? 1.12 : 1), W, true, true) > 2)) continue;
        for (let i = 0; i < facts.length; i += cols) rows.push(max(g.slice(i, i + cols).map(r => r.h)));
        const gap = Math.min(44, (end - top - rows.reduce((a, b) => a + b, 0)) / (rows.length - 1));
        if (gap < 14) continue;
        const used = rows.reduce((a, b) => a + b, 0) + gap * (rows.length - 1);
        let y = top + (end - top - used) / 2;
        rows.forEach((rh, r) => { for (let c = 0; c < cols && r * cols + c < facts.length; c++){ const i = r * cols + c; out.blocks.set(facts[i], { x: x + c * (W + 30), y: Math.round(y), w: W, ...g[i] }); } y += rh + gap; });
        ex.forEach((b, i) => out.blocks.set(b, { x: 80, y: Math.round(bot - ge[i].h), w: 1120, ...ge[i] }));
        out.img = fitRect(im.w, im.h, { x: 60, y: top + 8, w: x - 104, h: end - top - 18 });
        return out.img.w * out.img.h > im.w * im.h * 1.15;      // only worth it if the chart really grows
      }
      return false;
    });
  }
  if (chart) return null;
  if (kind === 'circle'){
    // a huge round photo running off the right edge; words keep clear of its curve
    const R = 720 * CIRCLE_K, X = 1280 - 454, curve = y => X + R - Math.sqrt(Math.max(0, R * R - (y - 360) ** 2));
    let w = Math.round(curve(hy0 + hfs0 * 1.2) - 80 - 26), hfs = headFit(w * 0.93, 1, 40);
    if (!hfs){ w = Math.round(curve(hy0 + hfs0 * 2.35) - 80 - 26); hfs = headFit(w, 2, 36); }
    if (!hfs) return null;
    out.img = { x: X, y: 0, w: 454, h: 720 };
    out.headline = { x: 80, y: hy0, w, fs: hfs };
    let bot = 645;
    if (s.callout){
      const cw = Math.min(840, Math.round(curve(cy0) - 80 - 30));
      let cfs = cfs0; while (cfs > 23 && blockLines(s.callout, cfs, cw * 0.95, false, true) > 1) cfs--;
      if (blockLines(s.callout, cfs, cw * 0.95, false, true) > 1) return null;
      out.callout = { x: 80, y: cy0, w: cw, fs: cfs }; bot = cy0 - 24;
    }
    return column(80, X - 80 - 32, Math.round(hy0 + blockLines(s.headline, hfs, w, true, true) * hfs * 1.14 + 20), bot) ? out : null;
  }
  if (kind === 'idea'){
    // the closing line, large on a dark panel under the photo
    if (!s.callout || hasFill(s.callout) || !(contentLayout(s).callout || {}).board) return null;
    const PW = 430, PH = 330, x = PW + 54, w = 1280 - x - 62, hfs = headFit(w, 2, 36), cw = PW - 84;
    let cfs = 40; while (cfs > 27 && blockLines(s.callout, cfs, cw * 0.94, true, true) * cfs * 1.2 > 300) cfs--;
    const ch = blockLines(s.callout, cfs, cw * 0.94, true, true) * cfs * 1.2;
    if (!hfs || ch > 300) return null;
    out.img = { x: 0, y: 0, w: PW, h: PH };
    out.panel = { x: 0, y: PH, w: PW, h: 720 - PH };
    out.headline = { x, y: hy0, w, fs: hfs };
    out.callout = { x: 42, y: Math.round(PH + (720 - PH - ch) / 2), w: cw, fs: cfs, color: '#ffffff', align: 'left' };
    return column(x, w, Math.round(hy0 + blockLines(s.headline, hfs, w, true, true) * hfs * 1.14 + 24), 640) ? out : null;
  }
  if (kind === 'center'){
    // one thing, seen from its sides: the photo in the middle, facts left and right of it
    if (facts.length !== 4 || ex.length > 1) return null;
    const hfs = headFit(1120, 1, 38), W = 366;
    if (!hfs) return null;
    out.headline = { x: 80, y: hy0, w: 1120, fs: hfs, align: 'center' };
    let bot = 645;
    if (s.callout){
      let cfs = cfs0; while (cfs > 23 && blockLines(s.callout, cfs, 900, false, true) > 1) cfs--;
      if (blockLines(s.callout, cfs, 900, false, true) > 1) return null;
      out.callout = { x: 160, y: cy0, w: 960, fs: cfs, align: 'center' }; bot = cy0 - 20;
    }
    const top = Math.round(hy0 + hfs * 1.14 + 22);
    return stepF(f => {
      const g = fitBlocks(facts, W, f, false), ge = fitBlocks(ex, 1000, f, false), end = bot - (ex.length ? ge[0].h + 16 : 0), half = (end - top) / 2;
      const r0 = Math.max(g[0].h, g[2].h), r1 = Math.max(g[1].h, g[3].h);
      if (r0 > half - 12 || r1 > half - 12 || end - top < 330) return false;
      const y0 = Math.round(top + (half - r0) / 2), y1 = Math.round(top + half + (half - r1) / 2);
      facts.forEach((b, i) => out.blocks.set(b, { x: i < 2 ? 62 : 1280 - 62 - W, y: i % 2 ? y1 : y0, w: W, ...g[i], align: i < 2 ? 'right' : 'left' }));
      ex.forEach((b, i) => out.blocks.set(b, { x: 140, y: Math.round(bot - ge[i].h), w: 1000, ...ge[i], align: 'center' }));
      out.img = { x: 460, y: top, w: 360, h: end - top };
      return true;
    });
  }
  if (kind === 'slant'){
    const TOPW = 550, lean = TOPW * (1 - SLANT_K), X = y => Math.round(TOPW - lean * y / 720) + 46, wAt = y => 1280 - 58 - X(y);
    const hw = wAt(hy0), hfs = headFit(hw, 2, 36);
    if (!hfs) return null;
    out.img = { x: 0, y: 0, w: TOPW, h: 720 };
    out.headline = { x: X(hy0), y: hy0, w: hw, fs: hfs };
    let bot = 645;
    if (s.callout){
      const cw = wAt(cy0);
      let cfs = cfs0; while (cfs > 23 && blockLines(s.callout, cfs, cw * 0.95, false, true) > 1) cfs--;
      if (blockLines(s.callout, cfs, cw * 0.95, false, true) > 1) return null;
      out.callout = { x: X(cy0), y: cy0, w: cw, fs: cfs }; bot = cy0 - 22;
    }
    const top = Math.round(hy0 + blockLines(s.headline, hfs, hw, true, true) * hfs * 1.14 + 20);
    return stepF(f => {
      for (let gap = 26; gap >= 12; gap--){
        let y = top; const m = new Map();
        for (const b of bl){ const g = fitBlocks([b], wAt(y), f, false)[0]; m.set(b, { x: X(y), y: Math.round(y), w: wAt(y), ...g }); y += g.h + gap; }
        if (y - gap <= bot){ out.blocks = m; return true; }
      }
      return false;
    });
  }
  if (kind === 'path'){
    // steps along a line, for facts that happen in order
    const n = facts.length;
    if (n < 3 || n > 5 || ex.length > 1) return null;
    const hfs = headFit(1120, 1, 38), pitch = 1146 / n, W = Math.floor(pitch - 26), bot = s.callout ? cy0 - 20 : 645;
    if (!hfs || (s.callout && callH(1120, cfs0) > cfs0 * 1.5)) return null;
    return stepF(f => {
      const g = fitBlocks(facts, W, f, false), ge = fitBlocks(ex, 1120, f, false), eh = ex.length ? ge[0].h + 14 : 0, rh = max(g.map(r => r.h));
      if (facts.some((b, i) => blockLines(b.headline, g[i].hfs * (b.style === 'stat' ? 1.12 : 1), W, true, true) > 3)) return false;
      const strip = Math.min(250, Math.floor(bot - eh - rh - 48 - 18 - hfs * 1.14 - 34));
      if (strip < 165) return false;
      const hy = strip + 34, y = Math.round(hy + hfs * 1.14 + 18 + 48);
      out.img = { x: 0, y: 0, w: 1280, h: strip };
      out.headline = { x: 80, y: hy, w: 1120, fs: hfs };
      facts.forEach((b, i) => out.blocks.set(b, { x: Math.round(80 + i * pitch), y, w: W, ...g[i] }));
      ex.forEach((b, i) => out.blocks.set(b, { x: 80, y: Math.round(bot - ge[i].h), w: 1120, ...ge[i] }));
      return true;
    });
  }
  if (kind === 'flip'){
    const x = FLIP_W + 50, w = 1280 - x - 62, hy = H0.y != null ? H0.y : 46, hfs = headFit(w, 2, 36);
    if (!hfs) return null;
    out.img = { x: 0, y: 0, w: FLIP_W, h: 720 };
    out.headline = { x, y: hy, w, fs: hfs };
    let bot = 645;
    if (s.callout){
      // one line if a slightly smaller size allows it, else two, kept above the slide number
      let cfs = cfs0;
      while (cfs > 23 && blockLines(s.callout, cfs, w * 0.95, false, true) > 1) cfs--;
      if (blockLines(s.callout, cfs, w * 0.95, false, true) > 1) cfs = Math.min(cfs0, 26);
      const n = blockLines(s.callout, cfs, w * 0.95, false, true);
      if (n > 2) return null;
      const cy = n > 1 ? Math.round(650 - 2 * cfs * 1.5) : (C0.y != null ? C0.y : 600);
      out.callout = { x, y: cy, w, fs: cfs }; bot = cy - 24;
    }
    return column(x, w, Math.round(hy + blockLines(s.headline, hfs, w, true, true) * hfs * 1.14 + 20), bot) ? out : null;
  }
  if (kind === 'top'){
    const cols = { 2: 2, 3: 3, 4: 2 }[facts.length];
    if (!cols || ex.length > 1) return null;
    const x = 80, w = 1120, gapX = 52, W = Math.round((w - gapX * (cols - 1)) / cols), hy = STRIP_H + 34, hfs = headFit(w, 1, 38);
    if (!hfs) return null;
    out.img = { x: 0, y: 0, w: 1280, h: STRIP_H };
    out.headline = { x, y: hy, w, fs: hfs };
    let bot = 650;
    if (s.callout){
      if (callH(w, cfs0) > cfs0 * 1.5) return null;
      out.callout = { x, y: 604, w, fs: cfs0 }; bot = 582;
    }
    const top = Math.round(hy + hfs * 1.14 + 16);
    for (let f = Math.min(1.12, f0 * 1.06); f >= fMin - 0.001; f -= 0.01){
      const g = fitBlocks(facts, W, f, false), ge = fitBlocks(ex, w, f, false), rows = [];
      for (let i = 0; i < facts.length; i += cols) rows.push(Math.max(...g.slice(i, i + cols).map(r => r.h)));
      const n = rows.length + ex.length, sum = rows.reduce((a, b) => a + b, 0) + ge.reduce((t, r) => t + r.h, 0);
      const gap = n > 1 ? Math.min(30, (bot - top - sum) / (n - 1)) : (bot - top - sum >= 0 ? 20 : -1);
      if (gap < 13) continue;
      let y = top;
      rows.forEach((rh, r) => {
        for (let c = 0; c < cols && r * cols + c < facts.length; c++){
          const i = r * cols + c; out.blocks.set(facts[i], { x: x + c * (W + gapX), y: Math.round(y), w: W, ...g[i] });
        }
        y += rh + gap;
      });
      ex.forEach((b, i) => out.blocks.set(b, { x, y: Math.round(y), w, ...ge[i] }));
      return out;
    }
  }
  return null;
}
/* set a slide in an arrangement. false: it can't take that one (nothing is changed) */
function arrangeSlide(s, kind, shot){
  if (kind === 'original'){ restoreArrangement(s); return true; }
  if (!canArrange(s)) return false;
  const before = JSON.stringify(s);
  restoreArrangement(s);
  const plan = planArrangement(s, kind);
  if (!plan){ const old = JSON.parse(before); for (const k of Object.keys(s)) delete s[k]; Object.assign(s, old); return false; }
  const im = s.images[0], boxes = s.boxes || {};
  s.arr = { kind, boxes: JSON.parse(JSON.stringify({ headline: pickGeom(boxes.headline || {}, ['x', 'y', 'w', 'fs']), callout: pickGeom(boxes.callout || {}, ['x', 'y', 'w', 'fs']) })),
    img: { ...pickGeom(im, GEOM_IMG), oval: !!im.oval } };
  if (!['flip', 'top'].includes(kind)){
    s.arr.look = JSON.parse(JSON.stringify({ headline: pickGeom(boxes.headline || {}, LOOK_BOX), callout: pickGeom(boxes.callout || {}, LOOK_BOX) }));
    s.arr.spot = { ...plan.img };
    if (plan.panel) s.arr.panel = plan.panel;
  }
  s.boxes = { ...boxes };
  for (const k of ['headline', 'callout']) if (plan[k]) s.boxes[k] = { ...(s.boxes[k] || {}), ...plan[k] };
  for (const [b, g] of plan.blocks){ b.o0 = pickGeom(b, g.align ? [...GEOM_BLOCK, 'align'] : GEOM_BLOCK); Object.assign(b, g); }
  im.o0 = pickGeom(im, GEOM_IMG);
  Object.assign(im, plan.img);
  if (!im.cutout){ im.edge = true; im.focus = bestCrop(shot, plan.img.w, plan.img.h).focus; if (SHAPES[kind]) im.shape = SHAPES[kind]; }
  // the photo's name goes along with it, into a corner
  let y = kind === 'top' ? STRIP_H - 16 : ['path', 'idea', 'center'].includes(kind) ? im.y + im.h - 16 : im.cutout ? im.y + im.h + 6 : 720 - 30;
  for (const t of [...(s.texts || [])].reverse()){
    const fs = t.fs || 32, tw = t.w || Math.min(FLIP_W - 60, blockLines(t.text, fs, 1e6, false, true) && Math.ceil(_blkCtx.measureText(stripFill(t.text)).width) + 26);
    t.o0 = pickGeom(t, LOOK_TEXT);
    if (!im.cutout && !t.bg){ t.bg = 'rgba(12,20,30,0.78)'; t.color = '#ffffff'; }   // plain words get lost on a full-size photo
    y -= Math.round(fs * 1.35 + (t.bg ? 16 : 0));
    Object.assign(t, { x: Math.round(['top', 'path', 'circle'].includes(kind) ? 1280 - 28 - tw : kind === 'center' ? 640 - tw / 2 : im.cutout && kind === 'chart' ? im.x : 26), y });
    y -= 8;
  }
  s.arr.sig = slideGeomSig(s);
  return true;
}
/* ---- the wrap up with pictures: each main point under a photo from its own section ----
   A point belongs to the section whose running line says the same thing. The photos are small copies
   (im.wrap), so the fact slides keep theirs and Original just takes the copies away. */
const pointKey = t => stripFill(t || '').toLowerCase().replace(/^\s*\d+[.)]?\s+/, '').replace(/[^\p{L}\p{N}%]+/gu, ' ').trim();
const wrapBlocks = s => [...(s.blocks || [])].sort((a, b) => a.y - b.y || a.x - b.x);
/* the slides behind each point, or null if this isn't a wrap up of the slides before it */
function wrapSections(s, deck){
  if (!s || !deck || s.type !== 'content' || !s.fromTakeaway || s.say || s.roots) return null;
  const bl = s.blocks || [], n = bl.length;
  if (n < 2 || n > 5 || bl.some(b => b.style !== 'step' || b.body || b.pointer || !b.flowed || !(BLOCK_STEP_RE.exec(b.headline || '') || [])[2])) return null;
  if ((s.arrows || []).length || (s.rings || []).length || (s.marks || []).length || (s.annotations || []).length || (s.texts || []).length) return null;
  if (!s.arr && (s.images.length || bl.some(b => b.x !== bl[0].x || b.w !== bl[0].w))) return null;
  const before = deck.slides.slice(0, Math.max(0, deck.slides.indexOf(s))), keys = wrapBlocks(s).map(b => pointKey(b.headline));
  if (new Set(keys).size !== n) return null;
  const secs = keys.map(k => before.filter(x => x.anchor && !x.fromTakeaway && pointKey(x.anchor) === k));
  return secs.every(x => x.length) ? secs : null;
}
/* where the photos and words go, or null if the words would have to be too small. The words line up
   with the title; the photos run off both sides. */
function planWrap(s){
  const bl = wrapBlocks(s), n = bl.length, H = (s.boxes && s.boxes.headline) || {}, C = (s.boxes && s.boxes.callout) || {};
  const x0 = 80, gap = 24, pitch = (1200 - x0 + gap) / n, w = Math.floor(pitch - gap), hfs0 = H.fs || 45;
  const top = Math.max(128, Math.round((H.y != null ? H.y : 43) + blockLines(s.headline, hfs0, H.w || 1136, true, true) * hfs0 * 1.12 + 26));
  const end = (s.callout ? (C.y != null ? C.y : 590) - 26 : 650);
  let fit = null;
  for (let fs = 30; fs >= 24; fs--){
    const tw = w - Math.round(fs * 1.55), txt = bl.map(b => BLOCK_STEP_RE.exec(b.headline)[2]);
    if (txt.some(t => mathToPlainText(stripFill(t)).split(/\s+/).some(q => { blockLines(q, fs, 1e6, true, false); return _blkCtx.measureText(q).width > tw - 4; }))) continue;
    const hs = txt.map(t => Math.round(Math.max(1.35, blockLines(t, fs, tw, true, false) * 1.2) * fs)), ph = Math.min(350, end - Math.max(...hs) - 26 - top);
    if (ph >= 220) fit = { fs, hs, ph };
    if (ph >= 290) break;
  }
  if (!fit) return null;
  const y = top + fit.ph + 26, edge = i => i === 0 ? 0 : i === n ? 1280 : Math.round(x0 + pitch * i - gap / 2);
  return { cells: bl.map((b, i) => ({ x: edge(i) + (i ? 2 : 0), y: top, w: edge(i + 1) - edge(i) - (i ? 2 : 0) - (i < n - 1 ? 2 : 0), h: fit.ph })),
    blocks: bl.map((b, i) => [b, { x: Math.round(x0 + pitch * i), y, w, h: fit.hs[i], hfs: fit.fs }]) };
}
/* the picture for each point: its section's photo that crops best to the space, a chart only if there is no photo */
async function planPictures(s, deck){
  const secs = wrapSections(s, deck), was = JSON.parse(JSON.stringify(s));
  if (!secs) return null;
  restoreArrangement(was);
  const plan = planWrap(was);
  if (!plan) return { why: 'the points are too long to sit under pictures' };
  const picks = await Promise.all(secs.map(async (list, i) => {
    const all = list.flatMap(x => x.images.filter(m => m.src && !m.draw && !m.continued && !m.callback).map(im => ({ im, from: x })));
    const isChart = m => m.cutout || m.graphic, c = plan.cells[i];
    const shots = await Promise.all(all.map(async o => ({ ...o, chart: !!isChart(o.im), shot: await photoShot(o.im) })));
    const ok = shots.filter(o => o.shot).map(o => ({ ...o, crop: bestCrop(o.shot, c.w, c.h) }));
    for (const o of [...ok.filter(o => !o.chart).sort((a, b) => b.crop.kept - a.crop.kept), ...ok.filter(o => o.chart)]){
      const src = await wrapCopy(o.im, c, o.chart);
      if (src) return { ...o, src };
    }
    return null;
  }));
  const none = picks.findIndex(q => !q);
  return none >= 0 ? { why: `no picture has loaded for “${secs[none][0].anchor}”` } : { picks };
}
/* a light copy of a picture for the wrap up: a photo scaled down, a chart set whole on a plain panel */
async function wrapCopy(im, c, chart){
  try {
    const img = await loadForPixels((im.cutout && im.cutSrc) || im.src), W = img.naturalWidth, H = img.naturalHeight, cv = document.createElement('canvas'), x = cv.getContext('2d');
    if (chart){
      cv.width = c.w * 2; cv.height = c.h * 2;
      x.fillStyle = '#f4f6fa'; x.fillRect(0, 0, cv.width, cv.height);
      const k = Math.min(cv.width * 0.88 / W, cv.height * 0.88 / H);
      x.drawImage(img, (cv.width - W * k) / 2, (cv.height - H * k) / 2, W * k, H * k);
    } else {
      const k = Math.min(1, Math.max(c.w / W, c.h / H) * 1.5);
      cv.width = Math.round(W * k); cv.height = Math.round(H * k);
      x.drawImage(img, 0, 0, cv.width, cv.height);
    }
    return cv.toDataURL('image/jpeg', 0.82);
  } catch (e) { return null; }
}
function pictureWrap(s, picks){
  restoreArrangement(s);
  const plan = planWrap(s), boxes = s.boxes || {};
  if (!plan) return false;
  s.arr = { kind: 'pictures', boxes: JSON.parse(JSON.stringify({ headline: pickGeom(boxes.headline || {}, ['x', 'y', 'w', 'fs']), callout: pickGeom(boxes.callout || {}, ['x', 'y', 'w', 'fs']) })), cells: plan.cells };
  for (const [b, g] of plan.blocks){ b.o0 = pickGeom(b, GEOM_BLOCK); Object.assign(b, g); }
  picks.forEach((q, i) => {
    const im = { id: uid(), src: q.src, cutout: false, cutSrc: null, attr: {}, ...plan.cells[i], edge: true, wrap: true, focus: q.chart ? 0.5 : q.crop.focus };
    const alt = imgAlt(q.from, q.im);
    if (q.im.decorative) im.decorative = true;
    else if (alt && !altLooksJunk(alt)){ im.desc = alt; im.descAI = true; im.altFor = imgFingerprint(im); }
    if (plan.blocks[i][0].click) im.click = plan.blocks[i][0].click;      // a photo comes in with its point
    s.images.push(im);
  });
  s.arr.sig = slideGeomSig(s);
  return true;
}
/* the band of photos across a wrap up: the thin frame stops above it and starts again below */
function wrapBand(s){
  if (!s.arr || s.arr.kind !== 'pictures') return null;
  const im = s.images.find(m => m.wrap && m.edge && !m.cutout && (m.x <= 2 || m.x + m.w >= 1278));
  return im ? { y: im.y, h: im.h } : null;
}
/* mix up a whole lecture: each section opens as it was, then alternates, never the same way twice
   running where the slides allow it. Always gives the same answer for the same lecture. */
const LOOK_AGAIN = { original: [0, 0.5, 1, 2], flip: [0, 1, 2.5, 5], top: [0, 1, 2.5, 5], chart: [0, 0.5, 1, 2] }, BOLD_AGAIN = [0, 2.5, 7, 14];   // the bold looks stay special
function chooseArrangements(deck, shots){
  const picks = [];
  let prevAnchor = null, prevIdx = -9;
  deck.slides.forEach((s, i) => {
    if (!canArrange(s)) return;
    const first = !!s.anchor && s.anchor !== prevAnchor;
    prevAnchor = s.anchor || null;
    const o = { s, i, again: i === prevIdx + 1 && !first ? 10 : 2, cost: {}, fixed: movedByHand(s) || !!(s.arr && s.arr.picked) };   // a new section follows a pause at the board
    prevIdx = i;
    if (o.fixed) o.cost[arrangeKind(s)] = 0;
    else {
      const t = JSON.parse(JSON.stringify(s)), im = s.images[0], shot = shots.get(im.id), open = first ? 6 : 0;
      restoreArrangement(t);
      o.cost.original = first && !im.cutout ? 0 : 3;
      const plan = k => planArrangement(t, k), crop = p => Math.max(0, 0.8 - bestCrop(shot, p.img.w, p.img.h).kept) * 4;
      if (im.cutout){
        // a chart is worth making large wherever it falls
        if (plan('chart')) o.cost.chart = 0;
        if (plan('flip')) o.cost.flip = first ? 2.5 : 1;
      } else if (shot){
        const wide = shot.aspect >= 1.3;
        for (const [k, base, ok] of [['flip', 0.4, true], ['top', 0.4, wide], ['circle', 0, true], ['idea', 0, shot.aspect >= 0.9], ['center', 0.6, true], ['slant', 0.8, true]]){
          const p = ok && plan(k);
          if (p) o.cost[k] = open + base + crop(p);
        }
      }
    }
    picks.push(o);
  });
  // the best sequence overall: no look twice running where that can be helped, and none leaned on too often
  let beam = [{ c: 0, path: [], used: {} }];
  for (const o of picks){
    const next = [];
    for (const p of beam) for (const k of Object.keys(o.cost)){
      const n = p.used[k] || 0, costs = LOOK_AGAIN[k] || BOLD_AGAIN;
      next.push({ c: p.c + o.cost[k] + (p.path[p.path.length - 1] === k ? o.again : 0) + costs[Math.min(n, costs.length - 1)], path: [...p.path, k], used: { ...p.used, [k]: n + 1 } });
    }
    beam = next.sort((x, y) => x.c - y.c).slice(0, 300);
  }
  return picks.map((o, i) => ({ s: o.s, i: o.i, kind: beam[0].path[i], fixed: o.fixed }));
}
async function varyLayouts(){
  if (!guardDeck()) return;
  if (state.deck.look){ toast('The poster look already varies the layouts. To change one slide, use Poster arrangement in the Layout tab', 6000); return; }
  const d = state.deck, btn = $('#btn-vary');
  btn.disabled = true;
  try {
    const shots = new Map();
    await Promise.all(d.slides.filter(canArrange).map(async s => { const im = s.images[0]; if (!im.cutout) shots.set(im.id, await photoShot(im)); }));
    // the wrap up: skip one that already has its pictures, or that has been moved around by hand
    const wraps = [];
    for (const s of d.slides){
      if (arrangeKind(s) === 'pictures' || !wrapSections(s, d)) continue;
      const bl = wrapBlocks(s), gaps = bl.slice(1).map((b, i) => b.y - bl[i].y - bl[i].h);
      if (Math.max(...gaps) - Math.min(...gaps) <= 3) wraps.push({ s, plan: await planPictures(s, d) });
    }
    if (state.deck !== d) return;
    const picks = chooseArrangements(d, shots), ready = wraps.filter(w => w.plan && w.plan.picks), stuck = wraps.find(w => w.plan && w.plan.why);
    const stuckMsg = stuck ? `. The wrap up stays as words: ${stuck.plan.why}` : '';
    if (!picks.length && !ready.length){ toast(stuck ? 'Nothing to vary yet' + stuckMsg : 'No slides here to vary: this works on lecture-bundle slides with a column of points and one picture', 6000); return; }
    const todo = picks.filter(p => !p.fixed && p.kind !== arrangeKind(p.s));
    if (!todo.length && !ready.length){ toast('This lecture is already varied. To change one slide, use Arrangement in the Layout tab' + stuckMsg, stuck ? 7000 : 5000); return; }
    checkpoint();
    const wrapped = ready.filter(w => pictureWrap(w.s, w.plan.picks)).length;
    todo.forEach(p => arrangeSlide(p.s, p.kind, shots.get(p.s.images[0].id)));
    state.sel = null;
    refreshAll(); renderLayoutPanel();
    const set = picks.map(p => arrangeKind(p.s)).filter(k => k !== 'original'), looks = new Set(set).size;
    const waiting = picks.filter(p => !p.s.images[0].cutout && !shots.get(p.s.images[0].id)).length;
    toast((todo.length ? `Layouts varied: ${set.length} of ${picks.length} slides, in ${looks} different look${looks === 1 ? '' : 's'}${wrapped ? ', and pictures on the wrap up' : ''}. Undo puts it all back` : 'Pictures added to the wrap up. Undo takes them off') + stuckMsg + (waiting ? `. ${waiting} photo${waiting > 1 ? 's haven’t' : ' hasn’t'} loaded yet, so those slides were left alone` : ''), 7000);
  } finally { btn.disabled = false; }
}
async function chooseArrangement(kind){
  const s = cur();
  if (!s || kind === arrangeKind(s)) return;
  if (kind === 'pictures'){
    const d = state.deck, plan = await planPictures(s, d);
    if (cur() !== s || state.deck !== d || !plan) return;
    if (plan.why){ toast('This slide stays as words: ' + plan.why, 6000); return; }
    checkpoint(); pictureWrap(s, plan.picks);
    state.sel = null; refreshAll(); renderLayoutPanel();
    return;
  }
  const shot = kind === 'original' || !s.images[0] || s.images[0].cutout ? null : await photoShot(s.images[0]);
  if (cur() !== s) return;
  checkpoint();
  if (!arrangeSlide(s, kind, shot)){
    undoStack.pop(); updateToolbar();
    toast(kind === 'center' && s.blocks.filter(b => !isExampleBlock(b)).length !== 4 ? 'Center stage needs four facts, two for each side'
      : kind === 'idea' && !s.callout ? 'Big idea panel needs a closing line to show' : kind === 'idea' && hasFill(s.callout) ? 'The closing line has a blank to write in, so it stays off the dark panel'
      : 'The words on this slide would not fit that arrangement at a readable size', 5000);
    return;
  }
  if (s.arr) s.arr.picked = true;       // chosen by hand: the whole-lecture button leaves it be
  state.sel = null;
  refreshAll(); renderLayoutPanel();
}
/* ================= the poster look =================
   A whole-lecture look: one bright colour, very large type, photos to the slide's edges. It is a
   switch (deck.look) the teacher turns on; bundles import exactly as before. Turning it on writes new
   positions into each slide and keeps the old ones (.lo on every picture, block and label, s.look.o for
   the rest), so turning it off puts every slide back. Words, pictures, notes and clicks are not touched. */
const POSTER_COLORS = {
  sun:   { name: 'Yellow', c: '#f7ba2c' }, coral: { name: 'Coral', c: '#ff9d7e' }, sky:  { name: 'Sky blue', c: '#8fd0ee' },
  leaf:  { name: 'Green',  c: '#a5d56f' }, rose:  { name: 'Pink',  c: '#f6adc6' }, mint: { name: 'Mint',     c: '#7fd9c0' },
};
const POSTER_INK = '#1a1c1b', POSTER_PAPER = '#fbfaf5', POSTER_FONT = "'LF Poster',ui-sans-serif,system-ui,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const POSTER_NAMES = { title: 'Title', side: 'Color panel left', sideR: 'Color panel right', tall: 'Tall photo right', tallL: 'Tall photo left', band: 'Figure left', bandR: 'Figure right',
  panel: 'Points on color', panelR: 'Points on color, right', wide: 'Wide figure', split: 'Side by side', row: 'Photo row', stagger: 'Staggered', lead: 'Big first point', list: 'List', fine: 'Small print', big: 'Statement' };
const posterPal = deck => { const c = (POSTER_COLORS[deck.lookColor] || POSTER_COLORS.sun).c;
  return { accent: c, accent2: POSTER_INK, accentInk: POSTER_INK, darkSolid: POSTER_INK, lightSolid: POSTER_PAPER, darkBg: POSTER_INK, lightBg: POSTER_PAPER }; };
/* slide styles for a deck, with the poster font built in when it is used (exports must stand on their own) */
const posterFace = () => window.LF_POSTER_FONT ? `@font-face{font-family:'LF Poster';font-weight:200 800;src:url(${window.LF_POSTER_FONT}) format('woff2')}\n` : '';
const slideCSS = poster => (poster ? posterFace() : '') + SLIDE_CSS;
const posterFontReady = async () => { try { await Promise.all([800, 700, 400].map(w => document.fonts.load(`${w} 40px "LF Poster"`))); } catch (e) {} };

/* measuring, in the poster font */
let _pCtx = null;
function posterW(t, fs, wt, ls, font){
  _pCtx = _pCtx || document.createElement('canvas').getContext('2d');
  _pCtx.font = `${wt} ${fs}px ${font || POSTER_FONT}`;
  return _pCtx.measureText(t).width + ls * fs * t.length;
}
function posterLines(text, fs, w, wt, ls = 0, font){
  if (!text) return 0;
  const words = mathToPlainText(stripFill(text)).split(/\s+/).filter(Boolean);
  // words to write in are printed wider, with room around them
  const wide = new Set();
  if (hasFill(text)) for (const m of text.matchAll(FILL_RE)) for (const q of mathToPlainText(m[1]).split(/\s+/)) wide.add(q.replace(/[^\p{L}\p{N}]/gu, ''));
  const more = q => wide.size && wide.has(q.replace(/[^\p{L}\p{N}]/gu, '')) ? q.length * 0.2 * fs + fs * 0.9 : 0;
  let n = 1, cur = '', add = 0;
  for (const word of words){
    const next = cur ? cur + ' ' + word : word, m = more(word);
    if (cur && posterW(next, fs, wt, ls, font) + add + m + 2 > w){ n++; cur = word; add = m; } else { cur = next; add += m; }
  }
  return n;
}
const longestWord = (t, fs, wt, ls) => Math.max(0, ...mathToPlainText(stripFill(t || '')).split(/\s+/).map(w => posterW(w, fs, wt, ls)));
const PH_WT = 800, PH_LS = -0.03, PH_LH = 0.98;
/* the largest title that fits: { fs, h } */
function posterHead(text, w, max, min, lines, maxH = 1e9){
  for (let fs = max; fs >= min; fs -= 2){
    if (longestWord(text, fs, PH_WT, PH_LS) > w) continue;
    const n = posterLines(text, fs, w, PH_WT, PH_LS);
    if (n <= lines && n * fs * PH_LH <= maxH) return { fs, h: Math.ceil(n * fs * PH_LH + fs * 0.06), n };
  }
  return null;
}
/* "3. What …": the number hangs to the left of the lines */
const posterNum = (t, fs) => { const m = /^\s*\d{1,2}[.)]\s+(?=\S)/.exec(t || ''); return m && { t: m[0], w: posterW(m[0].trim() + ' ', fs, 700, -0.01) }; };
/* one text block at scale f (1 = 36px heading, 27px body) in width W */
function posterBlock(b, W, f, k = 1){
  const ex = isExampleBlock(b), step = b.style === 'step' && BLOCK_STEP_RE.exec(b.headline || '');
  const hfs = Math.round((ex ? 26 : b.style === 'stat' ? 42 : 36) * f * k), bfs = Math.round((ex ? 26 : 27) * f);
  if (ex) return { hfs: bfs, bfs, h: Math.ceil(posterLines(b.headline.replace(/\s*:?\s*$/, ': ') + b.body, bfs, W, 500) * bfs * 1.28) };
  if (step){
    const col = Math.round(hfs * 1.55), t = step[2] || '';
    const h = t ? posterLines(t, hfs, W - col, b.body ? 700 : 400) * hfs * 1.2 : hfs * 1.35;
    return { hfs, bfs, h: Math.ceil(t ? h + (b.body ? posterLines(b.body, bfs, W - col, 400) * bfs * 1.28 + 5 : 0) : Math.max(h, posterLines(b.body, bfs, W - col, 400) * bfs * 1.28)) };
  }
  if (longestWord(b.headline, hfs, 700, -0.01) > W) return { hfs, bfs, h: 1e6 };
  const num = posterNum(b.headline, hfs);
  if (num) return { hfs, bfs, h: Math.ceil(posterLines(b.headline.slice(num.t.length), hfs, W - num.w, 700, -0.01) * hfs * 1.1 + (b.body ? posterLines(b.body, bfs, W, 400) * bfs * 1.28 + 5 : 0)) };
  return { hfs, bfs, h: Math.ceil((b.headline ? posterLines(b.headline, b.style === 'stat' ? hfs * 1.12 : hfs, W, 700, -0.01) * hfs * 1.1 + (b.style === 'stat' ? hfs * 0.45 : 0) : 0)
    + (b.body ? posterLines(b.body, bfs, W, 400) * bfs * 1.28 + 5 : 0)) };
}
/* is a picture a figure (a chart, a map, a labelled drawing, several photos on one sheet)? Figures are never
   cropped. One flat colour covers a good share of a figure and almost none of a photo. */
const _figs = new Map();
/* a printed label on a photo: a small, solid white (or black) strip, wider than tall, with straight edges */
function photoLabels(d, W, H){
  const kind = q => d[q] > 200 && d[q + 1] > 200 && d[q + 2] > 200 ? 1 : 0, seen = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++){
    if (seen[i] || !kind(i * 4)) continue;
    let x0 = W, x1 = 0, y0 = H, y1 = 0, n = 0; const st = [i]; seen[i] = 1;
    while (st.length){
      const k = st.pop(), x = k % W, y = (k / W) | 0; n++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const m of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) if (m >= 0 && m < W * H && !seen[m] && kind(m * 4)){ seen[m] = 1; st.push(m); }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w < 32 || w > 210 || h < 9 || h > 44 || w < h * 1.8 || n < w * h * 0.38) continue;
    // straight edges: nearly every column is white at the top and bottom, and not white just outside
    let edge = 0, out = 0, N = 0;
    const any = (x, ys) => ys.some(y => y >= 0 && y < H && kind((y * W + x) * 4));
    for (let x = x0 + 2; x < x1 - 1; x++){ N += 2; edge += any(x, [y0, y0 + 1, y0 + 2]) + any(x, [y1, y1 - 1, y1 - 2]); out += !any(x, [y0 - 3]) + !any(x, [y1 + 3]); }
    if (edge > N * 0.9 && out > N * 0.85) return true;
  }
  return false;
}
async function isFigure(im){
  if (im.cutout || im.graphic) return true;
  const key = im.src.length + im.src.slice(-60);
  if (_figs.has(key)) return _figs.get(key);
  let r = true;                                           // can't tell: keep it whole
  try {
    const img = await loadForPixels(im.src), W = 240, H = Math.max(20, Math.round(240 * img.naturalHeight / img.naturalWidth));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(img, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data, n = new Map();
    for (let q = 0; q < d.length; q += 4){ const k = (d[q] >> 2) << 12 | (d[q + 1] >> 2) << 6 | d[q + 2] >> 2; n.set(k, (n.get(k) || 0) + 1); }
    const top = [...n.values()].sort((a, b) => b - a);
    r = top[0] > 0.085 * W * H || top[0] + (top[1] || 0) + (top[2] || 0) > 0.24 * W * H;
    if (!r){                                             // look closer for printed labels
      const W2 = 480, H2 = Math.max(20, Math.round(480 * img.naturalHeight / img.naturalWidth));
      cv.width = W2; cv.height = H2; x.drawImage(img, 0, 0, W2, H2);
      r = photoLabels(x.getImageData(0, 0, W2, H2).data, W2, H2) && 'labels';
    }
  } catch (e) { return true; }
  _figs.set(key, r);
  return r;
}
/* what the planner needs to know about a slide's pictures */
async function posterPics(s){
  return Promise.all((s.images || []).map(async im => {
    const fig = !im.src || await isFigure(im), shot = im.src ? await photoShot(im) : null;
    return { im, fig: !!fig, lab: fig === 'labels', shot, aspect: shot ? shot.aspect : im.w / im.h };
  }));
}
/* slides the poster look can lay out afresh; anything with pointers, rings, arrows or labels keeps its own places */
function posterCanPlan(s){
  if (arrangeKind(s) === 'pictures' || s.say || s.roots) return false;
  const bl = s.blocks || [], ims = s.images || [];
  if (['arrows', 'rings', 'marks'].some(k => (s[k] || []).length)) return false;
  if (ims.some(im => im.draw || im.continued || im.callback || !im.src) || ims.length > 4) return false;
  if (s.type === 'title') return ims.length <= 1 && !(s.texts || []).length;
  if (!(s.type === 'content' || (s.type === 'takeaway' && bl.length)) || (s.annotations || []).length) return false;
  if (bl.some(b => b.pointer || b.style === 'strike')) return false;
  if ((s.texts || []).length && ims.length !== 1) return false;
  if (!bl.length && !ims.length) return !!s.callout || !!s.headline;
  return ims.length < 2 || !bl.length || bl.length === ims.length;
}
const P_BOT = 674;                                        // the slide number sits below this line
/* where everything goes for one kind of poster slide, or null if the words would not fit at a readable size */
function posterPlan(s, kind, pics, d){
  const bl = [...(s.blocks || [])].sort((a, b) => Math.abs(a.y - b.y) > 12 ? a.y - b.y : a.x - b.x);
  const num = b => { const m = /^\s*(\d{1,3})[.)]?(\s|$)/.exec(b.headline || ''); return m ? +m[1] : NaN; };
  if (bl.length > 1 && bl.every(b => num(b) >= 0)) bl.sort((a, b) => num(a) - num(b));      // numbered points read in order
  const facts = bl.filter(b => !isExampleBlock(b)), exs = bl.filter(isExampleBlock), head = s.headline || '', call = s.callout || '';
  const out = { kind, panels: [], blocks: new Map(), imgs: [], crop: 0 };
  const panel = (x, y, w, h) => out.panels.push({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
  const callAt = (x, y, w, fs) => { out.callout = { x: Math.round(x), y: Math.round(y), w: Math.round(w), fs }; };
  const callH = (w, fs) => call ? Math.ceil(posterLines(call, fs, w, 700, -0.01) * fs * 1.16) : 0;
  /* the title (and the running line above it); returns where it ends, or null */
  const headAt = (x, y, w, max, min, lines, maxH) => {
    if (s.anchor){ const h = posterLines(s.anchor, 17, w, 600) * 21; out.anchor = { x, y, w }; y += h + 8; }
    if (!head){ out.head = { x, y, w, fs: min }; return y; }
    const r = posterHead(head, w, max, min, lines, maxH);
    if (!r) return null;
    out.tight = Math.max(0, 62 - r.fs) / 9;               // a cramped title counts against a layout
    out.head = { x, y, w, fs: r.fs };
    return y + r.h;
  };
  const put = (b, x, y, w, g) => out.blocks.set(b, { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: g.h, hfs: g.hfs, bfs: g.bfs, align: 'left' });
  const relax = pics.relax || 1;                           // only when nothing fits at a comfortable size
  const step = (fn, hi = 1.12, lo = 0.88) => { for (let f = hi; f >= lo * relax - 0.001; f -= 0.02) if (fn(f)) return true; return false; };
  /* blocks in a grid, examples across the full width below; returns the height */
  const gridAt = (x, y, W, cols, f, gapY, real, gapX = 32) => {
    const w = (W - gapX * (cols - 1)) / cols; let Y = y;
    for (let r = 0; r * cols < facts.length; r++){
      const row = facts.slice(r * cols, r * cols + cols), g = row.map(b => posterBlock(b, w, f));
      if (real) row.forEach((b, c) => put(b, x + c * (w + gapX), Y, w, g[c]));
      Y += Math.max(...g.map(o => o.h)) + gapY;
    }
    for (const b of exs){ const g = posterBlock(b, W, f); if (real) put(b, x, Y, W, g); Y += g.h + gapY; }
    return Y - gapY - y;
  };
  /* a column, spread down the room it has */
  const colAt = (x, top, w, bot, real = true, hi, lo) => step(f => {
    const g = bl.map(b => posterBlock(b, w, f)), sum = g.reduce((t, o) => t + o.h, 0), gap = bl.length > 1 ? Math.min(40, (bot - top - sum) / (bl.length - 1)) : 0;
    if (top + sum > bot || (bl.length > 1 && gap < (f > 0.86 ? 19 : 13))) return false;
    let y = top;
    if (real) bl.forEach((b, i) => { put(b, x, y, w, g[i]); y += g[i].h + gap; });
    return true;
  }, hi, lo);
  const cover = (p, x, y, w, h) => { const c = bestCrop(p.shot, w, h);
    if (p.aspect < w / h) c.focus = +(c.focus * 0.6).toFixed(2);      // cropping top and bottom: heads are near the top
    out.imgs.push({ im: p.im, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), focus: c.focus, edge: true }); const area = Math.min(w / h / p.aspect, p.aspect / (w / h)); if (area < 0.58) out.bad = true; out.crop += Math.max(0, 0.86 - c.kept) * 6 + Math.max(0, 0.72 - area) * 9; };
  const whole = (p, x, y, w, h) => { const g = fitRect(p.aspect * 1000, 1000, { x, y, w, h }); out.imgs.push({ im: p.im, ...g });
    const was = Math.max(1, Math.min(p.im.w * p.im.h, p.im.w * p.im.w / p.aspect)); if (pics.length === 1 && s.type !== 'title' && g.w * g.h < was * 0.6) out.bad = true; };
  const p0 = pics[0], n = pics.length;

  if (kind === 'title'){
    const r = posterHead(head, 1184, 216, 60, 2, 290); if (!r) return null;
    const subH = callH(1130, 34), hb = 30 + r.h, band = hb + (call ? subH + 14 : 0);
    out.head = { x: 48, y: 30, w: 1184, fs: r.fs };
    if (call) callAt(52, hb + 6, 1130, 34);
    const outs = titleOutcomes(s), col = p0 ? 520 : 1130;
    const py = Math.max(band + 24, 262);
    panel(0, 0, 1280, p0 ? py + 68 : Math.max(band + 40, 360));
    if (p0){ if (p0.fig){ panel(620, py, 660, 720 - py); out.panels[1].paper = true; whole(p0, 640, py + 16, 620, 720 - py - 32); } else cover(p0, 620, py, 660, 720 - py); }
    let y = out.panels[0].h + (r.n > 1 ? 28 : 40);
    out.presenter = { x: 52, y: Math.round(y), w: col, fs: 32 };
    y += 46;
    out.kicker = { x: 52, y: Math.round(y), w: col, fs: 24 };
    if (d && d.date) y += 36;
    out.titleRows = f => { let Y = y; const rows = []; bl.forEach((b, i) => { const fs = Math.round((i ? 24 : 28) * f), bf = Math.round(22 * f); if (i === 1) Y += 18;
      const h = Math.ceil(posterLines(b.headline, fs, col, 500) * fs * 1.24 + (b.body ? posterLines(b.body, bf, col, 400) * bf * 1.28 + 5 : 0)); rows.push([b, { x: 52, y: Math.round(Y), w: col, h, hfs: fs, bfs: bf, align: 'left' }]); Y += h + 12; }); return { rows, end: Y }; };
    for (let f = 1; f >= 0.7; f -= 0.03){ const t = out.titleRows(f); if (t.end <= 690){ t.rows.forEach(([b, g]) => out.blocks.set(b, g)); y = t.end; break; } if (f < 0.73) return null; }
    delete out.titleRows;
    if (outs.length){ out.outcomes = { x: 52, y: Math.round(y + 14), w: col, fs: outs.length > 3 ? 19 : 22 }; }
    return out;
  }
  if (kind === 'side' || kind === 'sideR'){
    // a colour panel with the title, a wide photo beside it, the points in columns below the photo
    if (n !== 1 || p0.fig || !bl.length) return null;
    const R = kind === 'sideR', px = R ? 850 : 0, ix = R ? 0 : 430;
    panel(px, 0, 430, 720);
    const hb = headAt(px + 44, 44, 350, 104, 50, 5, 440); if (hb == null) return null;
    if (call){ let ok = 0; for (let fs = 32; fs >= 24 && !ok; fs -= 2){ const h = callH(346, fs); if (hb + 40 + h <= P_BOT - 6){ callAt(px + 44, P_BOT - 6 - h, 346, fs); ok = 1; } } if (!ok) return null; }
    const k = facts.length, colsList = k === 1 ? [1] : k === 2 ? [2] : k === 3 ? [3, 2] : k === 4 ? [2] : [3, 2];
    for (const minPh of [360, 300]) for (const cols of colsList){
      if (step(f => { const h = gridAt(ix + 44, 0, 762, cols, f, 20, false); const ph = Math.min(P_BOT - h - 30, 850 / p0.aspect * 1.02); if (ph < minPh) return false;
        const slack = P_BOT - h - ph; cover(p0, ix, 0, 850, ph); gridAt(ix + 44, ph + Math.min(48, slack / 2 + 4), 762, cols, f, 20, true); return true; }, 1.12, minPh === 360 ? 0.94 : 0.88)) return out;
    }
    return null;
  }
  if (kind === 'tall' || kind === 'tallL'){
    // a photo the full height of the slide, the title on colour beside it, the points underneath
    if (n !== 1 || p0.fig || !bl.length) return null;
    const pw = Math.round(Math.max(480, Math.min(640, 720 * p0.aspect))), L = kind === 'tallL', x0 = L ? pw : 0, w = 1280 - pw, cfs = 29, ch = callH(w - 96, cfs);
    for (const lo of [0.98, 0.88]) for (const max of [104, 88, 74, 62]){
      const hb = headAt(x0 + 48, 40, w - 88, max, 48, 3, 310);
      if (hb == null || !colAt(x0 + 48, hb + 32 + 34, w - 96, call ? P_BOT - ch - 26 : P_BOT, true, 1.12, lo)) continue;
      panel(x0, 0, w, hb + 32);
      if (call) callAt(x0 + 48, P_BOT - ch, w - 96, cfs);
      cover(p0, L ? 0 : w, 0, pw, 720);
      if (L) out.foot = pw + 26;
      return out;
    }
    return null;
  }
  if (kind === 'band' || kind === 'bandR'){
    // the title across a band of colour, a figure below it with the points beside it
    if (n !== 1 || !p0.fig || !bl.length || p0.aspect > 2.6) return null;
    const hb = headAt(48, 26, 1184, 112, 56, 1) ?? headAt(48, 26, 1184, 76, 48, 2); if (hb == null) return null;
    panel(0, 0, 1280, hb + 22);
    const cfs = 29, ch = callH(1184, cfs), top = hb + 22, bot = call ? P_BOT - ch - 18 : P_BOT + 14;
    const fw = Math.round(Math.max(430, Math.min(760, (bot - top - 40) * p0.aspect))), tw = Math.min(520, 1280 - 48 - fw - 56 - 48), R = kind === 'bandR';
    if (!colAt(R ? 48 : 48 + fw + 56, top + 36, tw, call ? bot - 8 : P_BOT)) return null;
    whole(p0, R ? 1232 - fw : 48, top + 20, fw, bot - top - 40);
    if (call) callAt(48, P_BOT - ch, 1184, cfs);
    return out;
  }
  if (kind === 'panel' || kind === 'panelR'){
    // title and points together on a colour panel; the figure whole, or the photo full height, beside them
    if (n !== 1 || !bl.length) return null;
    const R = kind === 'panelR', cfs = 29;
    for (const lo of [0.98, 0.88]) for (const w of p0.fig && p0.aspect < 1.1 ? [560] : p0.fig ? [470, 520] : [470, 520, 570]) for (const max of [96, 84, 72, 62, 54]){
      const px = R ? 1280 - w : 0, fx = R ? 0 : w, hb = headAt(px + 44, 40, w - 80, max, 48, 3, 290);
      if (hb == null) continue;
      const inCall = call && !p0.fig ? callH(w - 84, cfs) : 0;
      if (!colAt(px + 44, hb + 34, w - 84, P_BOT - (inCall ? inCall + 28 : 0), true, 1.04, lo)) continue;
      panel(px, 0, w, 720);
      if (!p0.fig){ cover(p0, fx, 0, 1280 - w, 720); if (inCall) callAt(px + 44, P_BOT - inCall, w - 84, cfs); if (R) out.foot = 26; return out; }
      const ch = callH(1280 - w - 88, cfs);
      whole(p0, fx + 32, 28, 1280 - w - 64, (call ? P_BOT - ch - 16 : 696) - 28);
      if (call) callAt(fx + 44, P_BOT - ch, 1280 - w - 88, cfs);
      return out;
    }
    return null;
  }
  if (kind === 'wide'){
    // a wide figure across the slide, with any points in a row beneath it
    if (n !== 1 || (!p0.fig && bl.length)) return null;
    const hb = headAt(48, 24, 1184, 104, 52, 1) ?? headAt(48, 24, 1184, 72, 46, 2); if (hb == null) return null;
    panel(0, 0, 1280, hb + 20);
    const cfs = 29, ch = callH(1184, cfs), top = hb + 20, end = call ? P_BOT - ch - 18 : P_BOT + (bl.length ? 0 : 20);
    if (!bl.length) whole(p0, 48, top + 22, 1184, end - top - 22);
    else {
      const cols = Math.min(facts.length || 1, 4), need = 1184 / p0.aspect;
      if (facts.length > 4 || !step(f => { out.imgs = []; out.bad = false; const h = gridAt(48, 0, 1184, cols, f, 14, false, 40), room = end - h - 24 - top - 18; if (room < Math.min(need, 290 * relax * relax)) return false;
        const fh = Math.min(room, need); whole(p0, 48, top + 18, 1184, fh); gridAt(48, top + 18 + fh + Math.min(40, 24 + (room - fh) / 2), 1184, cols, f, 14, true, 40); return true; }, 1.12, 0.84)) return null;
    }
    if (call) callAt(48, P_BOT - ch, 1184, cfs);
    return out;
  }
  if (kind === 'split' || kind === 'row'){
    // photos edge to edge, each with its words right below it
    if (n < 2 || (kind === 'split') !== (n === 2)) return null;
    const ord = pics.slice().sort((a, b) => a.im.x - b.im.x), caps = bl.slice().sort((a, b) => a.x - b.x);
    const hb = headAt(48, 26, 1184, 104, 52, 1) ?? headAt(48, 26, 1184, 72, 46, 2); if (hb == null) return null;
    const minW = n === 2 ? 470 : n === 3 ? 270 : 240, top = hb + 20, cfs = 28, ch = callH(1184, cfs);
    /* widths for a given height: a figure or a wide photo gets exactly its own shape, the others share the rest */
    const widths = ph => { const own = ord.map(p => p.lab || (p.aspect > 1.65 && !p.fig) ? ph * p.aspect : 0), as = ord.map(p => Math.max(0.55, Math.min(2.2, p.aspect)));
      const share = idx => { const free = 1280 - own.reduce((a, b) => a + b, 0), sum = idx.reduce((t, i) => t + as[i], 0); return ord.map((p, i) => own[i] || free * as[i] / sum); };
      const idx = ord.map((p, i) => i).filter(i => !own[i]); let ws = idx.length ? share(idx) : own.map(w => w * 1280 / own.reduce((a, b) => a + b, 0));
      const low = idx.filter(i => ws[i] < minW), rest = idx.filter(i => ws[i] >= minW);
      if (low.length && rest.length){ low.forEach(i => { own[i] = minW; }); ws = share(rest); }
      return Math.min(...ws) >= 200 ? ws : null; };
    const lay = f => { let ws, gs, cap, ph = 400, natural;
      for (let i = 0; i < 4; i++){
        ws = widths(ph); if (!ws) return false;
        gs = caps.map((b, i) => posterBlock(b, ws[i] - (i ? 44 : 68), f, n === 2 ? 1.25 : 1)); cap = gs.length ? Math.max(...gs.map(g => g.h)) : 0;
        natural = Math.max(...ord.map((p, i) => ws[i] / p.aspect));
        ph = Math.min(natural, 470, P_BOT - (cap ? cap + 24 : 0) - (call ? ch + 22 : 0) - top);
      }
      if (ph < Math.min(natural, 330)) return false;
      if (ord.some((p, i) => (p.lab || (!p.fig && p.aspect > 1.65)) && Math.abs(ws[i] / ph / p.aspect - 1) > 0.03)) return false;
      let x = 0; const capY = top + ph + 24;
      ord.forEach((p, i) => { if (p.lab) whole(p, x, top, ws[i], ph); else if (p.fig){ panel(x, top, ws[i], ph); out.panels[out.panels.length - 1].paper = true; whole(p, x + 14, top + 12, ws[i] - 28, ph - 24); } else cover(p, x, top, ws[i], ph);
        if (caps[i]) put(caps[i], x + (i ? 22 : 48), capY, ws[i] - (i ? 44 : 68), gs[i]); x += ws[i]; });
      if (n === 2) out.panels.unshift({ x: 0, y: 0, w: Math.round(ws[0]), h: 720 }); else out.panels.unshift({ x: 0, y: Math.round(top + ph) - 1, w: 1280, h: 721 - Math.round(top + ph) });
      if (call) callAt(48, P_BOT - ch, 1184, cfs);
      return true; };
    if (!step(lay, 1.1, 0.84)) return null;
    return out;
  }
  if (kind === 'stagger'){
    // on solid colour, tall photos hung alternately from the top and the bottom
    if (n < 3 || n > 4 || bl.length !== n || call || pics.some(p => p.fig)) return null;
    const ord = pics.slice().sort((a, b) => a.im.x - b.im.x), caps = bl.slice().sort((a, b) => a.x - b.x), x0 = n === 4 ? 322 : 336, W = (1280 - x0 - 16 * n) / n;
    panel(0, 0, 1280, 720);
    if (headAt(44, 44, x0 - 66, 92, 44, 6, 560) == null) return null;
    return step(f => { const gs = caps.map(b => posterBlock(b, W - 4, f)), cap = Math.max(...gs.map(g => g.h)); if (cap > 210) return false;
      const ph = Math.min(470, 720 - cap - 70);
      ord.forEach((p, i) => { const x = x0 + i * (W + 16), up = i % 2 === 0; cover(p, x, up ? 0 : 720 - ph, W, ph); put(caps[i], x, up ? ph + 22 : 720 - ph - 24 - gs[i].h, W - 4, gs[i]); });
      return true; }, 1, 0.84) ? out : null;
  }
  if (kind === 'lead'){
    // the first point large across a band of colour, the others in columns under it
    if (n || bl.length < 3 || bl.length > 5 || bl.some(b => !b.body || !b.headline || b.style === 'step') || exs.length) return null;
    const hb = headAt(48, 28, 1184, 110, 56, 1) ?? headAt(48, 28, 1184, 80, 48, 2); if (hb == null) return null;
    const cfs = 29, ch = callH(1184, cfs), end = call ? P_BOT - ch - 24 : P_BOT, first = bl[0], rest = bl.slice(1);
    for (let bf = 46; bf >= 32; bf -= 2){
      const hf = Math.round(bf * 0.9), h1 = Math.ceil(posterLines(first.headline, hf, 1184, 700, -0.01) * hf * 1.1 + 5 + posterLines(first.body, bf, 1184, 400) * bf * 1.28), top = hb + 26, py = top + h1 + 52;
      const w = (1184 - 40 * (rest.length - 1)) / rest.length;
      for (let f = 1.3; f >= 0.88; f -= 0.03){
        const g = rest.map(b => posterBlock(b, w, f)), h = Math.max(...g.map(o => o.h));
        if (py + 44 + h > end) continue;
        panel(0, top, 1280, py - top); put(first, 48, top + 26, 1184, { h: h1, hfs: hf, bfs: bf });
        rest.forEach((b, i) => put(b, 48 + i * (w + 40), py + 44, w, g[i]));
        if (call) callAt(48, P_BOT - ch, 1184, cfs);
        return out;
      }
    }
    return null;
  }
  if (kind === 'list'){
    // the title on a colour panel, everything else in one clean column
    if (n || !bl.length) return null;
    panel(0, 0, 430, 720);
    const hb = headAt(44, 44, 350, 104, 46, 5, 440); if (hb == null) return null;
    if (call){ let ok = 0; for (let fs = 32; fs >= 24 && !ok; fs -= 2){ const h = callH(346, fs); if (hb + 40 + h <= P_BOT - 6){ callAt(44, P_BOT - 6 - h, 346, fs); ok = 1; } } if (!ok) return null; }
    return colAt(484, 52, 744, P_BOT - 4, true, 1.2, 0.88) ? out : null;
  }
  if (kind === 'fine'){
    // picture credits and other small print: two even columns
    if (n || bl.length < 2 || call) return null;
    const hb = headAt(48, 24, 1184, 76, 44, 1); if (hb == null) return null;
    panel(0, 0, 1280, hb + 18);
    const ord = [...bl].sort((a, b) => Math.abs(a.x - b.x) > 40 ? a.x - b.x : a.y - b.y), half = Math.ceil(ord.length / 2);
    for (let fs = 19; fs >= 11; fs--){
      const g = ord.map(b => Math.ceil(posterLines(b.headline, fs, 570, 500) * fs * 1.26 + (b.body ? posterLines(b.body, fs, 570, 400) * fs * 1.28 + 5 : 0)));
      const cols = [g.slice(0, half), g.slice(half)], top = hb + 42, room = P_BOT - top, sums = cols.map(c => c.reduce((a, v) => a + v, 0) + 9 * (c.length - 1));
      if (Math.max(...sums) > room) continue;
      const gap = Math.min(22, 9 + (room - Math.max(...sums)) / half);
      cols.forEach((c, k) => { let y = top; c.forEach((h, i) => { put(ord[k * half + i], 48 + k * 614, y, 570, { h, hfs: fs, bfs: fs }); y += h + gap; }); });
      return out;
    }
    return null;
  }
  if (kind === 'big'){
    // only a title (and perhaps a closing line): fill the slide with it
    if (n || bl.length || !head) return null;
    panel(0, 0, 1280, 720);
    const r = posterHead(head, 1130, 170, 60, 4, 470), ch = callH(1130, 40); if (!r) return null;
    const y = Math.round((700 - r.h - (call ? ch + 26 : 0)) / 2);
    if (headAt(56, y, 1130, 170, 60, 4, 470) == null) return null;
    if (call) callAt(60, out.head.y + r.h + 26, 1130, 40);
    return out;
  }
  return null;
}
const POSTER_KINDS = ['side', 'tall', 'sideR', 'tallL', 'band', 'panel', 'bandR', 'panelR', 'wide', 'split', 'row', 'stagger', 'lead', 'list', 'fine', 'big'];
/* every kind that works for a slide, cheapest first */
function posterOptions(s, pics, d){
  if (!posterCanPlan(s)) return [];
  if (s.type === 'title'){ const p = posterPlan(s, 'title', pics, d); return p ? [{ kind: 'title', cost: 0, plan: p }] : []; }
  if (!pics.relax){ const o = posterOptions(s, Object.assign([...pics], { relax: 1 }), d); return o.length ? o : posterOptions(s, Object.assign([...pics], { relax: 0.86 }), d); }
  const small = (s.blocks || []).length > 5 && s.blocks.every(b => b.hfs <= 16), w0 = pics[0] && pics[0].aspect, bare = (s.blocks || []).every(b => !b.body || !b.headline);
  const base = { side: 0, sideR: 0.6, tall: 0.3, tallL: 0.7, band: 0, bandR: 0.8, panel: 0.1, panelR: 0.6, wide: w0 > 1.8 ? -3 : (s.blocks || []).length ? 3 : 0, split: 0, row: 0, stagger: 0.4, lead: bare ? 5 : -1, list: 0, fine: small ? -9 : 9, big: 0 };
  return POSTER_KINDS.map(kind => { const plan = posterPlan(s, kind, pics, d); return plan && !plan.bad && { kind, plan, cost: base[kind] + plan.crop + (plan.tight || 0) }; }).filter(Boolean).sort((a, b) => a.cost - b.cost);
}
const POSTER_KEEP_IMG = ['x', 'y', 'w', 'h', 'edge', 'focus', 'shape', 'oval', 'whole', 'o0'], POSTER_KEEP_TEXT = ['x', 'y', 'w', 'fs', 'bg', 'color', 'align', 'o0'], POSTER_KEEP_BLOCK = ['x', 'y', 'w', 'h', 'hfs', 'bfs', 'align', 'o0'];
function posterOff(s){
  const L = s.look;
  if (!L) return;
  s.boxes = L.o.boxes ? JSON.parse(JSON.stringify(L.o.boxes)) : undefined;
  if (!L.o.boxes) delete s.boxes;
  if (L.o.theme == null) s.theme = null; else s.theme = L.o.theme;
  if (L.o.noTheme) delete s.theme;
  (s.blocks || []).forEach(b => { if (b.lo){ putGeom(b, b.lo, POSTER_KEEP_BLOCK); delete b.lo; } });
  (s.texts || []).forEach(t => { if (t.lo){ putGeom(t, t.lo, POSTER_KEEP_TEXT); delete t.lo; } });
  s.images.forEach((im, i) => {
    if (im.lo){ putGeom(im, im.lo, POSTER_KEEP_IMG); delete im.lo; }
    else if (L.kind !== 'plain' && L.o.imgs[i]){ delete im.edge; delete im.focus; delete im.whole; Object.assign(im, fitRect(im.w, im.h, L.o.imgs[i])); }   // swapped in since
  });
  if (L.o.arr) s.arr = L.o.arr;
  delete s.look;
}
/* set one slide in the poster look. choose(options) picks the kind; with nothing to pick from, the slide keeps its own places */
function posterOn(s, pics, d, choose){
  const o = { boxes: s.boxes ? JSON.parse(JSON.stringify(s.boxes)) : null, theme: s.theme, noTheme: !('theme' in s), imgs: s.images.map(m => pickGeom(m, GEOM_IMG)) };
  for (const b of s.blocks || []) b.lo = pickGeom(b, POSTER_KEEP_BLOCK);
  for (const t of s.texts || []) t.lo = pickGeom(t, POSTER_KEEP_TEXT);
  for (const im of s.images) im.lo = pickGeom(im, POSTER_KEEP_IMG);
  const arr = s.arr && s.arr.kind !== 'pictures' ? s.arr : null;
  if (arr) restoreArrangement(s);                          // plan from the bundle's own places
  const opts = posterOptions(s, pics, d), pick = opts.length ? choose(opts) : null;
  s.theme = 'light';
  s.look = { kind: 'plain', panels: [], o };
  if (!pick){
    if (arr){                                              // back to how it was arranged
      s.arr = arr; if (o.boxes) s.boxes = JSON.parse(JSON.stringify(o.boxes));
      for (const b of s.blocks || []) putGeom(b, b.lo, POSTER_KEEP_BLOCK);
      for (const t of s.texts || []) putGeom(t, t.lo, POSTER_KEEP_TEXT);
      for (const im of s.images) putGeom(im, im.lo, POSTER_KEEP_IMG);
    }
    posterPlainBand(s, d); return null;
  }
  if (arr) o.arr = arr;
  const p = pick.plan, boxes = s.boxes = s.boxes || {};
  Object.assign(s.look, { kind: pick.kind, panels: p.panels }, p.foot ? { foot: p.foot } : {}, p.anchor ? { anchor: p.anchor } : {});
  const box = (k, g) => { const was = boxes[k] || {}; boxes[k] = { ...(was.color ? { color: was.color } : {}), ...(was.hidden ? { hidden: true } : {}), ...g }; };
  const left = s.type === 'title' ? { align: 'left' } : {};
  box('headline', { ...p.head, ...left });
  if (p.callout) box('callout', { ...p.callout, ...left });
  if (s.type === 'title'){ box('presenter', { ...p.presenter, ...left }); box('kicker', { ...p.kicker, ...left }); if (p.outcomes) box('outcomes', { ...p.outcomes, ...left }); }
  for (const [b, g] of p.blocks) Object.assign(b, g);
  for (const g of p.imgs){
    const im = g.im;
    for (const k of ['edge', 'focus', 'shape', 'oval', 'whole']) delete im[k];
    Object.assign(im, { x: g.x, y: g.y, w: g.w, h: g.h }, g.edge ? { edge: true, focus: g.focus } : { whole: true });
  }
  s.look.cells = p.imgs.map(g => ({ x: g.x, y: g.y, w: g.w, h: g.h, ...(g.edge ? { edge: true } : {}) }));
  if (pick.kind === 'title') return pick;
  // a photo's name tag goes to its lower corner
  const im = s.images[0]; let y = im ? im.y + im.h - 16 : 0;
  for (const t of [...(s.texts || [])].reverse()){
    const fs = Math.min(t.fs || 24, 24), tw = Math.min(im.w - 40, Math.ceil(posterW(mathToPlainText(stripFill(t.text)), fs, 600, 0)) + 28);
    y -= Math.round(posterLines(t.text, fs, tw - 24, 600) * fs * 1.3 + 16);
    Object.assign(t, { fs, w: tw, x: im.x + 16, y, bg: im.whole ? undefined : POSTER_PAPER, color: POSTER_INK, align: 'left' });
    if (im.whole) delete t.bg;
    y -= 8;
  }
  return pick;
}
/* a slide that keeps its own places: the wider type is eased down until each text takes the room it had, and a band
   of colour goes behind the title when nothing else is up there (measured on the drawn slide) */
function posterPlainBand(s, d){
  if (s.type === 'section'){ s.look.panels = [{ x: 0, y: 0, w: 1280, h: 720 }]; return; }
  for (const b of s.blocks || []){
    if (!b.h || !b.w) continue;
    const ex = isExampleBlock(b), step = b.style === 'step' ? blockStepCol(b) : 0, room = b.flowed ? b.h : Math.max(b.h, blockTextH(b) * 0.9);
    const high = (hf, bf) => ex ? posterLines(b.headline + ' ' + b.body, bf, b.w, 500) * bf * 1.28
      : (b.headline ? posterLines(b.headline, hf, b.w - step, 700, -0.01) * hf * 1.1 : 0) + (b.body ? posterLines(b.body, bf, b.w - step, 400) * bf * 1.28 + 5 : 0);
    let k = 1; while (k > 0.8 && high(b.hfs * k, b.bfs * k) > room + 2) k -= 0.02;
    if (k < 1){ b.hfs = Math.round(b.hfs * k); b.bfs = Math.round(b.bfs * k); }
  }
  const h = (s.boxes && s.boxes.headline) || {}, L = s.type === 'content' ? contentLayout(s).headline : null;
  if (!s.headline || h.hidden || s.type === 'title') return;
  if (L){
    const w = h.w || L.w, was = h.fs || L.fs || 45, n = Math.max(1, blockLines(s.headline, was, w, true, true));
    let fs = was; while (fs > 24 && posterLines(s.headline, fs, w, PH_WT, PH_LS) > n) fs--;
    if (fs !== was) s.boxes = { ...(s.boxes || {}), headline: { ...h, fs } };
  }
  const host = el('div', '', 'position:fixed;left:-4000px;top:0;width:1280px;height:720px;');
  document.body.appendChild(host);
  try {
    const node = renderSlide(s, { ...d, look: 'poster' }, { index: Math.max(0, d.slides.indexOf(s)), total: d.slides.length });
    host.appendChild(node);
    const base = host.getBoundingClientRect(), sc = base.width / 1280 || 1, box = n => { const q = n.getBoundingClientRect(); return { t: (q.top - base.top) / sc, b: (q.bottom - base.top) / sc, w: q.width, h: q.height }; };
    const head = node.querySelector('[data-box="headline"]') || [...node.children].find(n => n.textContent.trim() === s.headline.trim());
    if (!head) return;
    const hb = box(head), end = Math.round(hb.b + 14);
    if (hb.t > 130 || end > 260) return;
    const clash = [...node.children].some(n => { if (n === head || n.matches('.lf-lookpanel,.lf-footer,.lf-credit,.lf-flow,.lf-runanchor,.lf-motif')) return false; const q = box(n.matches('svg') ? n.querySelector('path,line,circle,text,ellipse,rect') || n : n); return q.w > 0 && q.h > 0 && q.b > hb.t + 6 && q.t < end + 4; });
    if (!clash) s.look.panels = [{ x: 0, y: 0, w: 1280, h: end }];
  } finally { host.remove(); }
}
/* the whole lecture: the best kind for each slide, not the same one twice running where that can be helped */
async function posterDeck(d){
  await posterFontReady();
  const all = [];
  for (const s of d.slides) if (!s.look) all.push({ s, pics: await posterPics(s) });
  return () => {
    let prev = '';
    const used = {}, fam = k => k.replace(/[RL]$/, '');
    for (const { s, pics } of all){
      const pick = posterOn(s, pics, d, opts => {
        const cost = o => o.cost + (o.kind === prev ? 3 : fam(o.kind) === fam(prev) ? 1.6 : 0) + (used[o.kind] || 0) * 0.45;
        return opts.reduce((a, b) => cost(b) < cost(a) ? b : a);
      });
      prev = pick ? pick.kind : '';
      if (pick) used[prev] = (used[prev] || 0) + 1;
    }
  };
}
/* the switch, the colour, and one slide's arrangement */
const POSTER_ORDER = Object.keys(POSTER_COLORS);
const posterColorFor = d => POSTER_ORDER[[...(d.title || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % POSTER_ORDER.length];
function posterStart(d, go, color){
  d.look = 'poster';
  d.lookColor = color || d.lookColor || posterColorFor(d);
  go();
}
/* the homepage: one job over several lectures, one at a time, with a progress box and a Stop button.
   work(deck, say, id) handles one lecture; say(text) adds to the progress line, and throws once Stop is clicked. */
const lecturesN = n => `${n} lecture${n === 1 ? '' : 's'}`;
async function homeBatch(ids, title, work){
  if (picWaiting) return null;
  picWaiting = true;
  const dlg = $('#pic-wait'), go = $('#pic-wait-go'), no = $('#pic-wait-cancel'), line = $('#pic-wait-text');
  const out = { stop: false, bad: [] }, STOP = new Error('stopped');
  no.textContent = 'Stop'; go.hidden = true;
  no.onclick = () => { out.stop = true; no.disabled = true; no.textContent = 'Stopping…'; };
  dlg.oncancel = e => { e.preventDefault(); no.onclick(); };
  $('#pic-wait-title').textContent = title;
  dlg.showModal();
  try {
    for (const [i, id] of ids.entries()){
      if (out.stop) break;
      const name = (deckIndex().find(e => e.id === id) || {}).title || 'Untitled deck';
      const at = `Lecture ${i + 1} of ${ids.length}: ${name}`;
      line.textContent = at;
      await sleepMs(30);                               // let the line above show
      try {
        const d = await loadDeck(id);
        if (!d) throw new Error('not found');
        await work(d, t => { if (out.stop) throw STOP; line.textContent = `${at}. ${t}`; }, id);
      } catch (e) { if (e !== STOP) out.bad.push(name); }
    }
  } finally {
    picWaiting = false;
    dlg.oncancel = no.onclick = null; no.disabled = false; no.textContent = 'Cancel'; go.hidden = false;
    if (dlg.open) dlg.close();
  }
  return out;
}
/* the poster look on (how = 'auto' or a colour) or off for every ticked lecture on show. Each one is saved
   as it is finished, so stopping part way leaves whole lectures only. */
async function bulkPoster(how){
  const ids = shownSelection(), off = how === 'off', color = POSTER_COLORS[how] ? how : null;
  if (!ids.length || picWaiting) return;
  save.flush();                                        // the last edits of a lecture that was just open
  if (!off && !await picturesReady(ids, { poster: true })) return;
  let done = 0, already = 0;
  const run = await homeBatch(ids, off ? 'Taking the poster look off' : 'Putting the poster look on', async (d, say, id) => {
    if (off ? !d.look : d.look && (!color || d.lookColor === color)){ already++; return; }
    if (off){ d.slides.forEach(posterOff); delete d.look; }
    else if (d.look) d.lookColor = color;
    else posterStart(d, await posterDeck(d), color);
    await putDeck(d);
    if (state.deck && state.deck.id === id) state.deck = null;      // the copy in memory is the old one
    done++;
  });
  if (!run) return;
  renderHome();
  const { stop, bad } = run, L = lecturesN;
  toast([done ? (off ? `Poster look off for ${L(done)}` : `Poster look on for ${L(done)}`) : stop || bad.length ? '' : `Nothing to change: the poster look is already ${off ? 'off' : 'on'}`,
    done && already ? `${L(already)} already had it ${off ? 'off' : 'on'}` : '', stop ? 'Stopped, and the rest are unchanged' : '',
    bad.length ? `Could not change ${bad.join(', ')}` : ''].filter(Boolean).join('. '), 7000);
}
/* the slides of every ticked lecture on show, as a PDF and a web page each, in one ZIP. The same files as
   Export makes for one lecture; no AI, and the lectures themselves are not changed. */
async function bulkSlides(){
  const ids = shownSelection();
  if (!ids.length || picWaiting) return;
  save.flush();
  if (!await picturesReady(ids)) return;
  let zip;
  try { zip = new (await ensureJSZip())(); }
  catch (e){ toast('Could not load the ZIP library. Check your internet connection and try again', 7000); return; }
  const used = new Set(), noPdf = [];
  let done = 0;
  const run = await homeBatch(ids, 'Exporting slides (PDF + HTML)', async (deck, say) => {
    if (!deck.slides || !deck.slides.length) throw new Error('empty');
    say('Loading the pictures');
    await ensureEmbedded(deck);
    if (deckHasMath(deck)) await ensureKatex().catch(() => {});
    const ex = forExport(deck), html = standaloneHTML(ex);
    let pdf = null;
    const slide = (k, n) => say(`PDF slide ${k} of ${n}`);
    try { pdf = await buildSlidesPDF(ex, { onProgress: slide }); }
    catch (e){ say('Saving'); noPdf.push(deck.title || 'Untitled deck'); }       // say() throws again if it was Stop
    const base = safeName(deck.title);
    let name = base, n = 2;
    while (used.has(name.toLowerCase())) name = base + '-' + (n++);
    used.add(name.toLowerCase());
    zip.file(name + '.html', html, { compression: 'DEFLATE', compressionOptions: { level: 3 } });
    if (pdf) zip.file(name + ' - slides.pdf', pdf);       // already compressed
    done++;
  });
  if (!run) return;
  const { stop, bad } = run;
  if (done){
    toast('Making the ZIP…', 60000);
    try {
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE', streamFiles: true });
      const f = folderHere();
      downloadBlob(safeName(f ? folderName(f) : 'LectureFlow') + '-slides.zip', blob);
    } catch (e){ toast('Could not make the ZIP. Try fewer lectures at a time', 8000); return; }
  }
  toast([done ? `Downloaded ${lecturesN(done)} as ${noPdf.length === done ? 'HTML' : 'PDF and HTML'}, in one ZIP` : 'Nothing was exported', stop ? `Stopped${done ? ', so the ZIP has only the finished ones' : ''}` : '',
    noPdf.length ? `No PDF could be made for ${noPdf.join(', ')}` : '', bad.length ? `Could not export ${bad.join(', ')}` : ''].filter(Boolean).join('. '), 8000);
}
async function togglePoster(){
  if (!guardDeck()) return;
  const d = state.deck, btn = $('#btn-poster');
  if (d.look){
    checkpoint();
    d.slides.forEach(posterOff); delete d.look;
    state.sel = null; refreshAll(); renderLayoutPanel();
    toast('Poster look off. Every slide is back where it was');
    return;
  }
  if (!await picturesReady([d.id], { poster: true })) return;
  if (state.deck !== d || d.look) return;
  btn.disabled = true;
  try {
    const go = await posterDeck(d);
    if (state.deck !== d) return;
    checkpoint();
    posterStart(d, go);
    state.sel = null; refreshAll(); renderLayoutPanel();
    const kept = d.slides.filter(s => s.look && s.look.kind === 'plain').length;
    toast(`Poster look on${kept ? `. ${kept} slide${kept === 1 ? ' keeps its' : 's keep their'} own arrangement` : ''}. Pick a color beside the button, or click it again to go back`, 6000);
  } finally { btn.disabled = false; }
}
async function posterSlide(s, kind){
  const d = state.deck, pics = await posterPics(s);
  if (cur() !== s || !d.look) return;
  await posterFontReady();
  checkpoint();
  posterOff(s);
  pics.forEach((p, i) => { p.im = s.images[i]; });
  posterOn(s, pics, d, opts => (kind && opts.find(o => o.kind === kind)) || opts[0]);
  state.sel = null; refreshAll(); renderLayoutPanel();
}
/* a little drawing of a poster layout, from its own plan */
function posterIcon(p, col){
  const r = (o, f) => `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="${f}"/>`;
  return `<svg viewBox="0 0 1280 720">${r({ x: 0, y: 0, w: 1280, h: 720 }, POSTER_PAPER)}${p.panels.map(q => r(q, q.paper ? POSTER_PAPER : col)).join('')}${p.imgs.map(q => r(q, '#7d8a92')).join('')}`
    + `${p.head ? r({ x: p.head.x, y: p.head.y + 14, w: Math.min(p.head.w, 520), h: 48 }, POSTER_INK) : ''}${[...p.blocks.values()].map(g => r({ x: g.x, y: g.y + 6, w: Math.min(g.w * 0.8, 340), h: 24 }, POSTER_INK)).join('')}</svg>`;
}
async function posterCards(list, s){
  list.appendChild(el('div', 'layout-note arr-head', '', 'Poster arrangement'));
  const spot = el('div', 'poster-cards'); list.appendChild(spot);
  list.appendChild(el('div', 'layout-note arr-head', '', 'Other layouts'));
  const pics = await posterPics(s);
  if (cur() !== s || !s.look || !spot.isConnected) return;
  const t = JSON.parse(JSON.stringify(s));                 // plan on a copy, from the slide's own places
  posterOff(t); if (t.arr && t.arr.kind !== 'pictures') restoreArrangement(t);
  const opts = posterOptions(t, pics.map((p, i) => ({ ...p, im: t.images[i] })), state.deck);
  if (!opts.length){ spot.appendChild(el('div', 'layout-note', '', 'This slide has its own arrangement, so the poster look only changes its colors and type')); return; }
  for (const o of opts){
    const card = el('div', 'layout-card' + (s.look.kind === o.kind ? ' current' : ''));
    card.dataset.poster = o.kind; card.title = POSTER_NAMES[o.kind];
    card.innerHTML = posterIcon(o.plan, posterPal(state.deck).accent);
    card.appendChild(el('div', 'lc-name', '', POSTER_NAMES[o.kind]));
    card.addEventListener('click', () => posterSlide(s, o.kind));
    spot.appendChild(card);
  }
  cropSliders(spot, s);
}
/* a poster size as PowerPoint points: Arial stands in for the poster font there, so shrink until it wraps the same */
function posterPt(text, fs, w, wt, ls){
  const n = posterLines(text || '', fs, w, wt, ls);
  let a = fs;
  const wd = wt >= 600 ? 700 : 400, sub = 'Arial,"Liberation Sans",sans-serif', words = mathToPlainText(stripFill(text || '')).split(/\s+/);
  while (a > 11 && (posterLines(text || '', a, w * 0.98, wd, 0, sub) > n || words.some(q => posterW(q, a, wd, 0, sub) > w * 0.97))) a--;
  return Math.round(a * 0.75 * 2) / 2;
}
function cropSliders(list, s){
  const crops = s.images.filter((m, i) => m.edge && !m.cutout && (m.wrap || i === 0 || s.look)).sort((a, b) => a.x - b.x);
  for (const im of crops){
    const lab = el('label', 'field arr-crop', '', im.wrap || (s.look && crops.length > 1) ? `Photo ${crops.indexOf(im) + 1} crop` : im.shape || arrangeKind(s) === 'idea' ? 'Photo crop' : im.w > im.h ? 'Photo crop: up to down' : 'Photo crop: left to right');
    const r = document.createElement('input');
    r.type = 'range'; r.id = 'arr-focus' + (crops.indexOf(im) || ''); r.min = 0; r.max = 100; r.value = Math.round((im.focus != null ? im.focus : 0.5) * 100);
    let marked = false;
    r.addEventListener('input', () => { if (!marked){ checkpoint(); marked = true; } im.focus = +r.value / 100; renderEditor(); });
    r.addEventListener('change', () => { marked = false; refreshAll(); });
    lab.appendChild(r); list.appendChild(lab);
  }
}
/* the Arrangement choices at the top of the Layout tab */
function arrangementCards(list, s){
  if (state.deck.look && s.look){ posterCards(list, s); return; }
  const wrap = arrangeKind(s) === 'pictures' || !!wrapSections(s, state.deck), names = wrap ? WRAP_NAMES : ARRANGE_NAMES;
  if (!wrap && !canArrange(s)) return;
  list.appendChild(el('div', 'layout-note arr-head', '', 'Arrangement'));
  for (const k of Object.keys(names).filter(k => wrap || (s.images[0].cutout ? CHART_KINDS.includes(k) : k !== 'chart'))){
    const card = el('div', 'layout-card' + (arrangeKind(s) === k ? ' current' : ''));
    card.dataset.arr = k;
    card.title = names[k];
    card.innerHTML = layoutIcon(k === 'pictures' ? 'gallery' : wrap ? 'statement' : ARRANGE_ICONS[k]);
    card.appendChild(el('div', 'lc-name', '', names[k]));
    card.addEventListener('click', () => chooseArrangement(k));
    list.appendChild(card);
  }
  cropSliders(list, s);
  if (state.deck.slides.some(x => x.arr)){
    const b = el('button', 'btn small arr-reset', '', 'Put every slide back to Original');
    b.type = 'button';
    b.addEventListener('click', () => { checkpoint(); state.deck.slides.forEach(restoreArrangement); state.sel = null; refreshAll(); renderLayoutPanel(); toast('Every slide is back to its original arrangement'); });
    list.appendChild(b);
  }
  list.appendChild(el('div', 'layout-note arr-head', '', 'Other layouts'));
}
/* a photo set against the slide's edge: which side it takes, so the number, credit and frame keep clear of it */
function edgePhoto(s){
  const im = s.arr && s.images.find(m => m.edge && !m.cutout);
  if (!im || im.x > 2 || im.y > 2) return null;
  if (im.shape === 'slant') return { left: Math.round(im.x + im.w * SLANT_K), top: 0 };
  if (s.arr.kind === 'idea') return { left: Math.max(im.x + im.w, s.arr.panel.w), top: 0 };
  return im.h >= 716 && im.w < 900 ? { left: im.x + im.w, top: 0 } : im.w >= 1276 && im.h < 500 ? { left: 0, top: im.y + im.h } : null;
}
/* the visible part of an edge photo, cut to its box (PowerPoint can only crop to the middle) */
/* a shaped photo with its coloured rim, cut out for PowerPoint */
async function shapeToPNG(src, im, rim){
  const k = 1.6, img = await loadForPixels(src), W = img.naturalWidth, H = img.naturalHeight, cv = document.createElement('canvas'), x = cv.getContext('2d');
  cv.width = Math.round(im.w * k); cv.height = Math.round(im.h * k); x.scale(k, k);
  x.fillStyle = rim; x.fill(new Path2D(shapePath(im.shape, im.w, im.h)));
  x.clip(new Path2D(shapePath(im.shape, im.w, im.h, shapeRim(im))));
  const z = Math.max(im.w / W, im.h / H), f = im.focus != null ? im.focus : 0.5;
  x.drawImage(img, (im.w - W * z) * f, (im.h - H * z) * f, W * z, H * z);
  return cv.toDataURL('image/png');
}
async function cropToBox(src, w, h, focus){
  try {
    const img = await loadForPixels(src), W = img.naturalWidth, H = img.naturalHeight, k = Math.min(W / w, H / h);
    const cw = w * k, ch = h * k, cv = document.createElement('canvas');
    cv.width = Math.round(cw); cv.height = Math.round(ch);
    cv.getContext('2d').drawImage(img, (W - cw) * focus, (H - ch) * focus, cw, ch, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.9);
  } catch (e) { return src; }
}
/* theme colours for a block's accent word */
function blockColors(accent, pal, dark){
  const ink = dark ? '#edf3f9' : '#17252f', muted = dark ? '#9fb2c4' : '#5b6b7c';
  const acc = dark ? pal.accent2 : (pal.accentInk || pal.accent);
  const c = /ochre|accent|gold|orange|amber/.test(accent) ? acc : /muted|grey|gray/.test(accent) ? muted : ink;
  return { ink, muted, acc: c };
}

/* one manifest picture into its slide's VISUAL_N zone, whole (contain, never cropped) */
async function placeBundleAsset(s, a){
  const z = s.bundle && s.bundle.zones && s.bundle.zones['visual_' + a.slot];
  const za = (z && z.attrs) || {};
  const shape = String(za.shape || a.shape || '').toLowerCase();
  const isGif = a.animated || /\.gif(\?|#|$)/i.test(a.src) || /^data:image\/gif/i.test(a.src);
  const im = { id: uid(), src: a.src, cutout: false, cutSrc: null,
    attr: a.cite ? { title: a.cite, sourceName: a.cite, ...(a.url ? { pageUrl: a.url } : {}) } : {} };
  if (a.alt || (s.bundle && s.bundle.visuals && s.bundle.visuals[a.slot])) im.desc = a.alt || s.bundle.visuals[a.slot];
  // http(s): fetched and embedded in the deck (the browser sends its own user agent;
  // a site that blocks cross-origin requests keeps its link and is retried on export)
  if (/^https?:/i.test(im.src)){
    const got = await fetchBundlePicture(im.src, isGif ? '&n=-1&output=gif' : '&output=' + (a.removeBg || shape === 'cutout' ? 'png' : 'jpg'));
    if (got) im.src = got;
    else {
      // could not copy it: show the link itself if the browser can display it
      const shown = bundleUrlCandidates(im.src)[0];
      try { await loadImageDim(shown, 8000); im.src = shown; } catch (e){ return null; }
    }
  } else await embedImage(im);
  let dim;
  try { dim = await loadImageDim(im.src); } catch (e){ return null; }
  const isPngData = /^data:image\/png;base64,/i.test(a.src);
  const masked = shape === 'circle' || shape === 'oval' || shape === 'ellipse';
  if (isGif || masked || shape === 'rect'){
    // animated GIFs stay untouched (a cut-out would freeze them); circles and ovals are masked photos
  } else if (a.transparent || (isPngData && !a.removeBg && a.transparent !== false && await hasTransparency(im.src))){
    im.cutout = true; im.cutSrc = im.src;
  } else if (a.removeBg || shape === 'cutout'){
    let cut = null, fig = null;
    if (a.removeBg) im.cutAsked = true;
    // "cutout" without "remove the background": a printed figure only loses the white paper around it
    if (!a.removeBg) try { fig = await figureCut(im.src); } catch (e){}
    if (fig) cut = fig.cut;
    else try { cut = await cutoutBestAvailable(im, {}); } catch (e){}
    // a removal that wiped the picture out is no use to anyone
    if (cut && !fig) try { if ((await cutReport(im.src, cut)).visible < 0.03) cut = await paperCutout(im.src); } catch (e){}
    if (!cut && !fig) try { cut = await cornerFloodCutout(im.src); } catch (e){}
    // a pale subject (a white protein ribbon, say) vanishes once cut out onto a light slide: keep the photo instead
    if (cut && !fig && !isDark(s) && await cutoutIsPale(cut)) cut = null;
    if (cut){ im.cutout = true; im.cutSrc = cut; }
    if (fig) im.paperCut = true;      // handled gently: nothing to repair later
  }
  if (masked && z){
    // a circle is the largest square in the zone, an oval fills it; the photo is cropped to the mask
    const side = Math.min(z.w, z.h);
    Object.assign(im, shape === 'circle' ? { x: z.x + (z.w - side) / 2, y: z.y + (z.h - side) / 2, w: side, h: side }
      : { x: z.x, y: z.y, w: z.w, h: z.h });
    im.oval = true;
  } else Object.assign(im, z ? fitRect(dim.w, dim.h, z) : defaultImagePlacement(s, dim.w, dim.h));
  if (masked && !z) im.oval = true;
  const bd = parseBorder(za.border != null ? za.border : a.border);
  if (bd){ im.borderW = bd.w; im.borderColor = bd.color; if (!im.oval && !im.cutout) im.border = true; }
  else if (bd === false){ im.borderW = 0; }
  if (noShadow(za.shadow != null ? za.shadow : a.shadow)) im.flat = true;
  const zi = za.z_index != null ? +za.z_index : (za.z != null ? +za.z : a.z);
  if (zi != null && !isNaN(zi)) im.z = 10 + zi;
  const ck = za.click != null ? +za.click : a.click;
  if (ck) im.click = ck;
  if (isGif) im.gif = true;
  im.altFor = imgFingerprint(im);
  im.bundleSlot = a.slot;
  // keep the label paired with its picture
  const ann = s.annotations[a.slot - 1];
  if (ann && s.bundle && s.bundle.placement === 'label-under-each-slot') ann.img = im.id;
  s.images.push(im);
  return im;
}
function hasTransparency(src){
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = Math.min(img.naturalWidth, 200), h = Math.max(1, Math.round(img.naturalHeight * w / img.naturalWidth));
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
        const d = ctx.getImageData(0, 0, w, h).data;
        for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return resolve(true);
        resolve(false);
      } catch (e){ resolve(false); }
    };
    img.onerror = () => resolve(false);
    img.src = src;
  });
}

/* "3px white", "4 #ffffff", "true", "none" → { w, color } (false = no border) */
const noShadow = v => /^(none|no|false|off|0|0px)$/i.test(String(v == null ? '' : v).trim());
function parseBorder(v){
  if (v == null || v === '') return null;
  const t = String(v).trim().toLowerCase();
  if (/^(none|no|false|0|0px)$/.test(t)) return false;
  const wm = t.match(/([\d.]+)\s*(px|pt)?/);
  const w = wm ? Math.max(1, Math.round(parseFloat(wm[1]) * (wm[2] === 'pt' ? PT_PX : 1))) : 5;
  const cm = t.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/i) || t.match(/\b(white|black|navy|ochre|gold|red|teal|green|blue|gray|grey|accent)\b/);
  const named = { white: '#ffffff', black: '#111820', navy: '#1f2f4a', ochre: '#c58a2a', gold: '#d9a521', red: '#d93a33',
    teal: '#178a8a', green: '#2f8f4e', blue: '#2563c9', gray: '#8a98a6', grey: '#8a98a6' };
  const color = cm ? (named[cm[0]] || (cm[0] === 'accent' ? null : cm[0])) : '#ffffff';
  return { w, color };
}
/* "40%" of span, "120px", or a bare number (a percentage) */
function bundlePct(v, span){
  if (v == null || v === '') return null;
  const t = String(v).trim();
  const n = parseFloat(t);
  if (isNaN(n)) return null;
  return /px$/i.test(t) ? n : n / 100 * span;
}
/* where a named zone sits on this slide: a placed picture wins over its zone */
function bundleRef(s, m, name){
  if (!name) return null;
  const k = bundleKey(String(name).trim());
  if (k === 'slide' || k === 'canvas' || k === 'page') return { x: 0, y: 0, w: BUNDLE_W, h: BUNDLE_H };
  const vm = k.match(/^visual_(\d+)$/);
  if (vm){
    const im = s.images.find(i => i.bundleSlot === +vm[1] && !i.callback);
    if (im) return { x: im.x, y: im.y, w: im.w, h: im.h, img: im, oval: !!im.oval };
  }
  if (k === 'callback'){
    const im = s.images.find(i => i.callback);
    if (im) return { x: im.x, y: im.y, w: im.w, h: im.h, img: im };
  }
  const z = m && m.zones && m.zones[k];
  return z ? { x: z.x, y: z.y, w: z.w, h: z.h } : null;
}
/* a mark's own box: percentages of the slide, or of the zone it is "in" / "on" */
function markRect(s, m, o){
  const ref = bundleRef(s, m, o.in || o.on || o.zone || o.target || o.over);
  const base = ref || { x: 0, y: 0, w: BUNDLE_W, h: BUNDLE_H };
  if (o.cx != null && o.cy != null && o.r != null){
    const r = bundlePct(o.r, base.w);
    return { x: base.x + bundlePct(o.cx, base.w) - r, y: base.y + bundlePct(o.cy, base.h) - r, w: 2 * r, h: 2 * r, ref, explicit: true };
  }
  if (o.x != null && o.y != null){
    const x = base.x + bundlePct(o.x, base.w), y = base.y + bundlePct(o.y, base.h);
    const w = o.w != null ? bundlePct(o.w, base.w) : (o.r != null ? 2 * bundlePct(o.r, base.w) : (/bracket/.test(o.kind || '') ? 16 : base.w * 0.15));
    const h = o.h != null ? bundlePct(o.h, base.h) : (o.r != null ? w : w);
    return { x, y, w, h, ref, explicit: true };
  }
  return ref ? { x: ref.x, y: ref.y, w: ref.w, h: ref.h, ref } : null;
}
/* where the ray from a box's centre toward (tx, ty) leaves the box (or its oval) */
function rectExit(r, tx, ty, gap = 10){
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const dx = tx - cx, dy = ty - cy, len = Math.hypot(dx, dy) || 1;
  let t;
  if (r.oval){ const a = r.w / 2, b = r.h / 2; t = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (b * b)); }
  else t = Math.min(Math.abs((r.w / 2) / (dx || 1e-9)), Math.abs((r.h / 2) / (dy || 1e-9)));
  return { x: Math.round(cx + dx * t + dx / len * gap), y: Math.round(cy + dy * t + dy / len * gap) };
}
function markColor(s, deck, rect, fallbackWhite = true, named){
  const pal = palette(deck);
  const nm = String(named || '').trim().toLowerCase();
  if (nm === 'accent') return isDark(s) ? pal.accent : (pal.accentInk || pal.accent);
  if (nm === 'primary' || nm === 'ink' || nm === 'text') return isDark(s) ? '#e9f1f8' : '#1f2d3a';
  if (nm){ const b = parseBorder('1px ' + nm); if (b && b.color) return b.color; }
  if (!rect) return null;
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  const overImage = s.images.some(im => !im.cutout && cx > im.x && cx < im.x + im.w && cy > im.y && cy < im.y + im.h);
  if (overImage && fallbackWhite) return '#ffffff';
  return isDark(s) ? pal.accent : (pal.accentInk || pal.accent);
}

/* CONTINUE_FROM, CALLBACK, ANNOTATIONS / CONNECTORS, PERSISTENT_ANCHOR and SECTION_HUB */
function applyBundleExtras(d, meta, lecture){
  // leader lines: VISUAL_N(px%, py%) → a point on the placed picture (or its zone)
  for (const s of d.slides) for (const b of s.blocks || []){
    if (!b.pointer) continue;
    const im = s.images.find(i => i.bundleSlot === b.pointer.slot && !i.callback);
    const z = s.bundle && s.bundle.zones && s.bundle.zones['visual_' + b.pointer.slot];
    const R = im || z;
    if (!R){ b.pointer = null; continue; }
    b.pointer.x = Math.round(R.x + R.w * b.pointer.px / 100);
    b.pointer.y = Math.round(R.y + R.h * b.pointer.py / 100);
  }
  const bySrc = n => d.slides.find(x => x.srcNum === n && !x.recap && !x.hub);
  const nums = Object.keys(meta).map(Number).sort((a, b) => a - b);
  const clone = (im, extra) => ({ ...JSON.parse(JSON.stringify(im)), id: uid(), ...extra });

  // progressive builds: the earlier slide's base visual, in the same place (chains follow in order)
  for (const n of nums){
    const m = meta[n], s = bySrc(n);
    if (!s || !m.continueFrom || !m.continueFrom.slide) continue;
    const src = bySrc(m.continueFrom.slide);
    if (!src) continue;
    const all = /^(all|every)/i.test(m.continueFrom.visuals || m.continueFrom.visual || '');
    let base = src.images.filter(im => !im.callback && (all || im.bundleSlot === 1 || im.continued));
    if (!base.length && src.images.length) base = [src.images.find(im => !im.callback)].filter(Boolean);
    const copies = base.map(im => clone(im, { continued: true, click: null }));
    s.images = [...copies, ...s.images];
    s.boxes = s.boxes || {};
    const card = isDark(s) ? 'rgba(12,22,30,.9)' : 'rgba(248,251,249,.94)';
    for (const k of ['headline', 'callout']){
      const bx = s.boxes[k] || {};
      if (bx.y == null) continue;
      const bh = (bx.fs || 40) * 2.4;
      if (copies.some(im => bx.x < im.x + im.w && bx.x + (bx.w || 600) > im.x && bx.y < im.y + im.h && bx.y + bh > im.y))
        s.boxes[k] = { ...bx, bg: bx.bg || card, front: true };
    }
    if (/^(all|yes|true)/i.test(m.continueFrom.marks || m.continueFrom.annotations || '')){
      s.rings = [...(src.rings || []).map(r => ({ ...r, id: uid(), click: null })), ...(s.rings || [])];
      s.marks = [...(src.marks || []).map(r => ({ ...r, id: uid(), click: null })), ...(s.marks || [])];
      s.arrows = [...(src.arrows || []).map(r => ({ ...JSON.parse(JSON.stringify(r)), id: uid(), click: null })), ...(s.arrows || [])];
    }
  }

  // callbacks: a small copy of an earlier slide's main picture, optionally crossed out
  for (const n of nums){
    const m = meta[n], s = bySrc(n);
    if (!s) continue;
    for (const cb of m.callbacks || []){
      const src = bySrc(parseInt(cb.slide, 10));
      const im0 = src && (src.images.find(im => im.bundleSlot === 1 && !im.callback) || src.images.find(im => !im.callback));
      if (!im0) continue;
      const corner = String(cb.zone || cb.at || 'top-right').toLowerCase();
      const W = cb.w ? bundlePct(cb.w, BUNDLE_W) : 156, H = cb.h ? bundlePct(cb.h, BUNDLE_H) : 100;
      let box;
      if (cb.x != null && cb.y != null) box = { x: bundlePct(cb.x, BUNDLE_W), y: bundlePct(cb.y, BUNDLE_H), w: W, h: H };
      else if (m.zones[bundleKey(corner)]) box = { ...m.zones[bundleKey(corner)] };
      else box = { x: /left/.test(corner) ? 80 : BUNDLE_W - 60 - W, y: /bottom/.test(corner) ? BUNDLE_H - 120 - H : 34, w: W, h: H };
      const ratio = im0.w / im0.h;
      const fit = fitRect(ratio * 1000, 1000, box);
      const thumb = clone(im0, { ...fit, callback: true, continued: false, click: cb.click ? +cb.click : null, bundleSlot: null,
        z: 30, border: !im0.cutout && !im0.oval, borderW: im0.cutout ? undefined : 3, borderColor: '#ffffff' });
      s.images.push(thumb);
      // keep the headline clear of a top corner thumbnail
      if (box.y < 120){
        s.boxes = s.boxes || {};
        const hb = s.boxes.headline || (s.boxes.headline = {});
        const hx = hb.x != null ? hb.x : 80;
        if (!/left/.test(corner)) hb.w = Math.max(400, Math.min(hb.w || 1120, fit.x - 24 - hx));
      }
      if (/cross|x/i.test(cb.stamp || '')){
        (s.marks = s.marks || []).push({ id: uid(), kind: 'cross', x: fit.x, y: fit.y, w: fit.w, h: fit.h,
          color: '#d93a33', width: 9, click: cb.stamp_click ? +cb.stamp_click : (cb.click ? +cb.click : null), onImg: thumb.id });
      }
    }
  }

  // drawn marks and connectors
  for (const n of nums){
    const m = meta[n], s = bySrc(n);
    if (!s || !(m.marks || []).length) continue;
    for (const o of m.marks){
      const click = o.click ? +o.click : null;
      const kind = (/arrow|connector|outline/.test(o.kind) || (o.fromConnectors && o.from && o.to)) ? 'arrow:' + o.kind : o.kind;
      if (/circle|ring/.test(kind) && !kind.startsWith('arrow:')){
        const r = markRect(s, m, o);
        if (!r) continue;
        // a ring "on" a whole zone sits just outside it
        const pad = (!r.explicit && r.ref) ? Math.round(Math.min(r.w, r.h) * 0.06) : 0;
        (s.rings = s.rings || []).push({ id: uid(), x: Math.round(r.x - pad), y: Math.round(r.y - pad), w: Math.round(r.w + 2 * pad), h: Math.round(r.h + 2 * pad),
          color: markColor(s, d, r, true, o.color), width: o.width ? parseFloat(o.width) : 5,
          dash: /dash/.test(kind) || /dash/i.test(o.style || ''), click });
      } else if (/line/.test(kind) && !kind.startsWith('arrow:')){
        let a, b;
        const ref = bundleRef(s, m, o.in || o.on || o.zone || o.target);
        const base = ref || { x: 0, y: 0, w: BUNDLE_W, h: BUNDLE_H };
        if (o.x1 != null){
          a = { x: base.x + bundlePct(o.x1, base.w), y: base.y + bundlePct(o.y1, base.h) };
          b = { x: base.x + bundlePct(o.x2, base.w), y: base.y + bundlePct(o.y2, base.h) };
        } else if (o.from && o.to){
          const A = bundleRef(s, m, o.from), B = bundleRef(s, m, o.to);
          if (!A || !B) continue;
          a = rectExit(A, B.x + B.w / 2, B.y + B.h / 2, 6); b = rectExit(B, A.x + A.w / 2, A.y + A.h / 2, 6);
        } else {
          const r = markRect(s, m, o);
          if (!r) continue;
          // a box draws its horizontal centre line unless it is taller than wide
          if (r.h > r.w){ a = { x: r.x + r.w / 2, y: r.y }; b = { x: r.x + r.w / 2, y: r.y + r.h }; }
          else { a = { x: r.x, y: r.y + r.h / 2 }; b = { x: r.x + r.w, y: r.y + r.h / 2 }; }
        }
        (s.marks = s.marks || []).push({ id: uid(), kind: 'line', x1: Math.round(a.x), y1: Math.round(a.y), x2: Math.round(b.x), y2: Math.round(b.y),
          dash: !/solid/.test(kind), color: markColor(s, d, { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }, true, o.color),
          width: o.width ? parseFloat(o.width) : 3, click });
      } else if (kind === 'bracket'){
        const r = markRect(s, m, o);
        if (!r) continue;
        (s.marks = s.marks || []).push({ id: uid(), kind: 'bracket', x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h),
          side: String(o.side || (r.w > r.h ? 'top' : 'left')).toLowerCase(), label: o.label || o.text || '',
          color: markColor(s, d, r, false, o.color), width: o.width ? parseFloat(o.width) : 3, click });
      } else if (/cross|x-?out/.test(kind)){
        const r = markRect(s, m, o);
        if (!r) continue;
        (s.marks = s.marks || []).push({ id: uid(), kind: 'cross', x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h),
          color: o.color ? markColor(s, d, r, false, o.color) : '#d93a33', width: o.width ? parseFloat(o.width) : 9, click,
          onImg: r.ref && r.ref.img ? r.ref.img.id : null });
      } else if (kind === 'text' || (o.text && !/circle|ring|line|bracket|cross|arrow/.test(kind))){
        const ref = bundleRef(s, m, o.in || o.on || o.zone || o.target);
        const base = ref || { x: 0, y: 0, w: BUNDLE_W, h: BUNDLE_H };
        const x = base.x + (bundlePct(o.x, base.w) || 0), y = base.y + (bundlePct(o.y, base.h) || 0);
        const fs = o.size ? Math.round(parseFloat(o.size) * (/px/.test(o.size) ? 1 : PT_PX)) : 20;
        const w = o.w != null ? bundlePct(o.w, base.w) : null;
        const onPhoto = s.images.some(im => !im.cutout && x > im.x && x < im.x + im.w && y > im.y && y < im.y + im.h);
        const estW = w || Math.min(TEXT_AUTO_MAX, String(o.text).length * fs * 0.6 + (onPhoto ? 34 : 8));
        (s.texts = s.texts || []).push({ id: uid(), text: o.text, x: Math.round(Math.max(40, Math.min(x, BUNDLE_W - 36 - estW))), y: Math.round(Math.min(y, BUNDLE_H - 60)),
          ...(w ? { w: Math.round(w) } : {}), fs, italic: true,
          color: onPhoto ? '#ffffff' : markColor(s, d, null, false, o.color || 'accent'),
          ...(onPhoto ? { bg: 'rgba(10,18,28,.66)' }
            : s.images.some(im => x > im.x && x < im.x + im.w && y > im.y && y < im.y + im.h)
              ? { bg: isDark(s) ? 'rgba(12,22,30,.9)' : 'rgba(248,251,249,.94)' } : {}), click });
      } else if (kind.startsWith('arrow:')){
        let a, b;
        const dirWord = String(o.curve || o.bend || '').toLowerCase().match(/up|down|left|right|over|under/);
        const D = dirWord ? { up: [0, -1], over: [0, -1], down: [0, 1], under: [0, 1], left: [-1, 0], right: [1, 0] }[dirWord[0]] : null;
        if (o.from && o.to){
          const A = bundleRef(s, m, o.from), B = bundleRef(s, m, o.to);
          if (!A || !B) continue;
          if (D){
            // an arrow bowing downward goes under a picture's label, not through it
            const withLabel = (R, name) => {
              const k = bundleKey(name || '').replace(/^visual_/, 'label_');
              const L = D[1] > 0 && k.startsWith('label_') && m.zones[k];
              let bottom = L ? L.y + L.h : R.y + R.h;
              // …or under a text block that sits beneath the picture
              if (D[1] > 0) for (const b of s.blocks || []){
                const cx = R.x + R.w / 2;
                if (cx > b.x && cx < b.x + b.w && b.y >= R.y + R.h - 10 && b.y < R.y + R.h + 160) bottom = Math.max(bottom, b.y + blockTextH(b));
              }
              return bottom > R.y + R.h ? { x: R.x, y: R.y, w: R.w, h: bottom - R.y } : R;
            };
            const A2 = withLabel(A, o.from), B2 = withLabel(B, o.to);
            // leave and arrive on the side the arc bows toward (over the top for curve=up)
            const edge = (R, gap) => D[1] ? { x: R.x + R.w / 2, y: D[1] < 0 ? R.y - gap : R.y + R.h + gap }
              : { x: D[0] < 0 ? R.x - gap : R.x + R.w + gap, y: R.y + R.h / 2 };
            a = edge(A2, 6); b = edge(B2, 10);
          } else { a = rectExit(A, B.x + B.w / 2, B.y + B.h / 2, 8); b = rectExit(B, A.x + A.w / 2, A.y + A.h / 2, 12); }
        } else if (o.x1 != null){
          a = { x: bundlePct(o.x1, BUNDLE_W), y: bundlePct(o.y1, BUNDLE_H) }; b = { x: bundlePct(o.x2, BUNDLE_W), y: bundlePct(o.y2, BUNDLE_H) };
        } else continue;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const curved = !/straight/.test(kind) && !/^(0|none|straight)$/i.test(o.bend || o.curve || '');
        let bend = 0;
        if (curved){
          const bv = String(o.bend || o.curve || '').toLowerCase();
          let sign;
          if (D){
            // the arc's normal is (-dy, dx): pick the sign that bows it toward D
            const nx = -(b.y - a.y), ny = (b.x - a.x);
            sign = (nx * D[0] + ny * D[1]) >= 0 ? 1 : -1;
          } else sign = /left|ccw|-/.test(bv) ? -1 : 1;
          let mag = parseFloat(bv) ? Math.abs(bundlePct(bv, len)) : len * (D ? 0.3 : 0.22);
          if (D && D[1] < 0){
            // the curve peaks half the bend above the chord: keep it below the headline
            const hz = (m.zones && m.zones.headline) || { y: 36, h: 70 };
            const hb = (s.boxes && s.boxes.headline) || {};
            const floor = (hb.y != null ? hb.y : hz.y) + Math.max(hz.h || 0, (hb.fs || 48) * 1.25) + 8;
            mag = Math.max(24, Math.min(mag, 2 * (Math.min(a.y, b.y) - floor)));
          } else if (D && D[1] > 0){
            // …and a downward one stays above the bottom line
            const cz = (m.zones && m.zones.callout) || { y: 620 };
            const cb = (s.boxes && s.boxes.callout) || {};
            const ceil = (cb.y != null ? cb.y : cz.y) - 28;   // clear of the rule above the bottom line
            mag = Math.max(24, Math.min(mag, 2 * (ceil - Math.max(a.y, b.y))));
          }
          bend = Math.round(sign * mag);
        }
        const white = /white|outline/.test(kind) || /white/i.test(o.color || '');
        (s.arrows = s.arrows || []).push({ id: uid(), from: { x: Math.round(a.x), y: Math.round(a.y) }, to: { x: Math.round(b.x), y: Math.round(b.y) },
          bend, style: white ? 'story' : undefined, width: white ? (o.width ? parseFloat(o.width) : 11) : (o.width ? parseFloat(o.width) : 4),
          color: white ? '#ffffff' : markColor(s, d, { x: a.x, y: a.y, w: 1, h: 1 }, true, o.color), click });
      }
    }
  }

  // running anchor line (lecture-wide in the header, or from a slide onward)
  const anchors = [...(lecture.anchors || [])];
  for (const n of nums) if (meta[n].anchor) anchors.push({ ...meta[n].anchor, from: n });
  for (const an of anchors){
    let text = an.text || an.label || an.line || String(an.raw || '').replace(/,?\s*(slides|from|to)\s*=\s*[^,]*/gi, '').trim();
    text = text.replace(/^["“]|["”]$/g, '').trim();
    if (!text) continue;
    const rm = String(an.slides || '').match(/(\d+)\s*(?:\.\.|–|-|to)\s*(\d+)/);
    const lo = rm ? +rm[1] : (an.from || 1), hi = rm ? +rm[2] : (an.to ? +an.to : 1e9);
    for (const s of d.slides)
      if (s.srcNum != null && s.srcNum >= lo && s.srcNum <= hi && s.type !== 'title'){
        s.anchor = text;
        // give the eyebrow line room: nudge a headline that hugs the top edge (and the lines tied under it) down
        const hb = s.boxes && s.boxes.headline;
        if (hb && hb.y != null && hb.y < 46 && effContentLayout(s) !== 'quote'){
          const dy = 46 - hb.y;
          for (const k of ['headline', 'say', 'roots']) if (s.boxes[k] && s.boxes[k].y != null) s.boxes[k].y += dy;
        }
      }
  }

  // section hubs: the roadmap again at each section boundary, this step highlighted
  const roadmap = d.slides.find(x => (x.type === 'roadmap' || x.bundleRoadmap) && !x.recap);
  const stops = roadmap ? (roadmap.roadmapStops || roadmap.annotations.map(a => stripFill((a.full && a.full.trim()) || a.text))) : [];
  const hubAt = [];
  const lh = lecture.hubs;
  if (lh){
    const list = String(lh.before || lh.slides || lh.at || '').match(/\d+/g);
    if (list) list.forEach((v, i) => hubAt.push({ before: +v, step: i + 1 }));
    else if (/auto|section|yes|true|on/i.test(lh.raw || ''))
      d.slides.filter(x => x.type === 'section' && x.srcNum != null).forEach((x, i) => hubAt.push({ before: x.srcNum, step: i + 1 }));
  }
  for (const n of nums){
    const h = meta[n].hub;
    if (!h || /^(no|none|false|off)$/i.test(h.raw || '')) continue;
    hubAt.push({ before: n, step: h.step ? +h.step : null });
  }
  hubAt.sort((a, b) => a.before - b.before);
  let auto = 0;
  if (roadmap && stops.length) for (const h of hubAt){
    const target = bySrc(h.before);
    if (!target) continue;
    const step = h.step != null ? h.step : ++auto;
    if (h.step != null) auto = h.step;
    const hub = { ...JSON.parse(JSON.stringify(roadmap)), id: uid(), type: 'roadmap', recap: true, hub: true, srcNum: null,
      recapHighlight: Math.max(0, Math.min(stops.length - 1, step - 1)), images: [], texts: [], boxes: {}, layout: null,
      rings: [], marks: [], arrows: [], anchor: null, bundle: null, bundleRoadmap: false,
      annotations: stops.map(t => ({ id: uid(), text: t, full: t })), notes: `Section ${step}: ${stops[step - 1] || ''}` };
    d.slides.splice(d.slides.indexOf(target), 0, hub);
  }
}

const deadLinks = (failed, dead) => !dead ? '' : `. ${dead === failed ? (dead === 1 ? 'That link points' : 'Those links point') : dead === 1 ? 'One of those links points' : dead + ' of those links point'} to a file Wikimedia doesn't have`;
let bundleLive = null;      // the lecture whose pictures are loading right now
async function importLectureBundle(file, bg = null){
  const work = { deck: null, left: () => 1 };
  try { return await importBundleNow(file, bg, work); }
  finally { picWork.delete(work); if (bundleLive && bundleLive === work.deck) bundleLive = null; }   // saved with its pictures by now
}
async function importBundleNow(file, bg, work){
  let parsed;
  try { parsed = parseBundleHtml(await file.text()); }
  catch (e){ if (bg) throw e; toast('Could not read the bundle: ' + e.message, 9000); return null; }
  const { outline, meta, lecture } = splitBundleOutline(parsed.outline);
  toast('Building the lecture from the bundle…', 4000);
  const deck = await buildPastedLecture(outline, { fill: false });
  if (!deck) { if (bg) throw new Error('its outline has no slides'); toast('The bundle\'s outline had no slides.', 8000); return null; }
  const d = bundleLive = work.deck = state.deck;
  let at = 0;
  work.left = () => parsed.assets.length - at;
  if (parsed.assets.length) picWork.add(work);
  const bySrc = n => d.slides.find(x => x.srcNum === n && !x.recap);
  checkpoint();
  for (const [n, m] of Object.entries(meta)){
    const s = bySrc(+n);
    if (s) applyBundleSlide(s, m);
  }
  if (d.slides.some(x => x.bundleRoadmap)) d.slides = d.slides.filter(x => !x.recap);
  let placed = 0, failed = 0;
  const credits = {};
  let assetN = 0, retries = 6, dead = 0;
  wikiBusy = false;
  await lookUpWiki(parsed.assets.map(a => a.src));
  for (const a of parsed.assets){
    at = parsed.assets.indexOf(a);
    if (bg) await bg.step(parsed.assets.indexOf(a), parsed.assets.length, d.title);
    if (/^https?:/i.test(a.src || '')) toast(`Loading pictures… ${++assetN}`, 2500);
    if (/upload\.wikimedia\.org/i.test(a.src || '')) await sleepMs(250);
    const s = bySrc(a.slide);
    if (!s){ failed++; continue; }
    if (!s.bundle) s.bundle = { zones: {}, placement: '', visuals: {} };
    let ok = false;
    const web = /^https?:/i.test(a.src || '');
    const gone = !!(wikiFacts.get(wikiFile(a.src)) || {}).missing;      // no such file: nothing to wait for
    for (let go = 0; !gone; go++){
      try { ok = !!(await (bg ? withinTime(placeBundleAsset(s, a), 90000, im => { s.images = s.images.filter(x => x !== im); }) : placeBundleAsset(s, a))); } catch (e){}
      // nobody is waiting on a background import, so a busy picture site gets more chances
      if (ok || !bg || !web || go > 1 || retries-- <= 0) break;
      await sleepMs(go ? 12000 : 4000);
    }
    if (ok) placed++;
    else {
      failed++;
      if (gone) dead++;
      s.notes = (s.notes ? s.notes.replace(/\s+$/, '') + '\n\n' : '') + (gone ? `Picture not loaded (VISUAL_${a.slot}): the bundle's link is wrong. Wikimedia has no file named “${wikiFile(a.src)}”${a.label ? ` (it should show: ${a.label})` : ''}. Add one with Picture search, or download it and drop it on the slide.`
        : `Picture not loaded (VISUAL_${a.slot}): ${a.src && !/^data:/.test(a.src) ? a.src : 'embedded image'}. Add it with Picture search, or download it and drop it on the slide.`);
    }
    if (a.cite) (credits[s.id] = credits[s.id] || []).push(`VISUAL_${a.slot}: ${a.cite}`);
  }
  work.left = () => missingCount(d);        // the ones it is still trying to replace
  applyBundleExtras(d, meta, lecture);
  d.slides.forEach(flowBlocks);
  // picture credits go into the speaker notes
  for (const s of d.slides) if (credits[s.id])
    s.notes = (s.notes ? s.notes.replace(/\s+$/, '') + '\n\n' : '') + 'Image credits: ' + credits[s.id].join('; ');
  // look the pictures over straight away (the slides are already on screen if this lecture is open)
  if (!bg && missingCount(d)){
    if (state.deck === d){ refreshAll(); await saveDeckNow(); }
    toast('Fixing pictures the bundle had wrong…', 30000);
  }
  const fix = await autoFixPictures(d, !bg);
  placed += fix.back + fix.picked; failed -= fix.back + fix.picked; dead = Math.max(0, Math.min(dead - fix.picked, failed));
  bundleLive = null;
  if (bg){ await measureDeckPictures(d); bg.done(d, placed, failed, dead, fix.picked); return d; }
  if (!state.deck || state.deck.id !== d.id){
    // another lecture was opened meanwhile: save this one with its pictures (unless it was deleted)
    const all = deckIndex(), e = all.find(x => x.id === d.id);
    if (!e) return null;
    await putDeck(d);
    Object.assign(e, { title: d.title || 'Untitled deck', updated: Date.now(), count: d.slides.length });
    saveIndex(all);
    toast(`“${d.title}” has all its pictures now: ${placed} placed${failed ? `, ${failed} could not be placed` : ''}${pickedNote(fix.picked)}`, 6000);
    return d;
  }
  refreshAll();
  await saveDeckNow();
  toast(`Bundle loaded: ${d.slides.length} slides, ${placed} picture${placed === 1 ? '' : 's'} placed`
    + (failed ? `, ${failed} could not be placed (click “⚠ Fix pictures” on the left)${deadLinks(failed, dead)}` : '') + pickedNote(fix.picked) + (d.fillIn ? ' (fill-in mode)' : '') + ` · LectureFlow ${APP_VERSION}`, 9000);
  return d;
}

/* resolves with p, or with null after ms (late(result) then tidies up if p finishes after all) */
function withinTime(p, ms, late){
  return new Promise((res, rej) => {
    let out = false;
    const t = setTimeout(() => { out = true; res(null); }, ms);
    p.then(v => { clearTimeout(t); if (out){ if (v && late) late(v); } else res(v); }, e => { clearTimeout(t); rej(e); });
  });
}

/* ================= several bundles at once =================
   Each bundle is built by a hidden copy of LectureFlow (this page in an iframe, ?bundle-worker),
   running the very same importer, one lecture at a time so picture sites aren't flooded. The copy
   never writes to storage: it hands the finished lecture back and this page files it. Whatever is
   open here can be edited, presented or closed meanwhile. Waiting bundles are kept in IndexedDB
   and picked up again if the page is closed or reloaded before they are done. */
const BUNDLE_WORKER = window !== window.parent && /[?&]bundle-worker\b/.test(location.search);
const BUNDLE_JOB = 'lectureflow.bundlejob.';
let bundleJobs = [];        // { id, name, folder, n, tries, text, status: waiting|working|failed, title, at, of, why }
let bundleBatch = null;     // counts for the closing message
let bundleRunning = false;

/* inside the hidden copy: called by the page that owns it */
async function runBundleJob(text, onStep){
  let out = null;
  await importLectureBundle({ text: async () => text }, {
    step: async (i, of, title) => {
      while (!navigator.onLine) await sleepMs(3000);    // offline: wait instead of losing pictures
      onStep(i, of, title);
    },
    done: (d, placed, failed, dead, picked) => { out = { json: JSON.stringify(d), placed, failed, dead, picked }; }
  });
  return out;
}

const bundleJobKeep = j => IDB.set(BUNDLE_JOB + j.id, JSON.stringify({ id: j.id, name: j.name, folder: j.folder, n: j.n, tries: j.tries, text: j.text })).catch(() => {});
const bundleJobDrop = j => IDB.del(BUNDLE_JOB + j.id).catch(() => {});

async function queueBundles(files){
  const folder = folderHere(), t = Date.now();
  const list = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const jobs = [];
  for (const [i, f] of list.entries()){
    const j = { id: uid(), name: f.name.replace(/\.html?$/i, ''), folder, n: t + i, tries: 0, status: 'waiting' };
    try {
      j.text = await f.text();
      j.title = (parseBundleHtml(j.text).outline.match(/^\s*#\s+(.+)$/m) || [])[1] || j.name;
      await bundleJobKeep(j);
    } catch (e){ j.status = 'failed'; j.why = /lecture-outline/.test(e.message) ? 'this file isn\'t a lecture bundle' : e.message; j.text = null; }
    jobs.push(j);
  }
  bundleJobs.push(...jobs);
  const n = jobs.filter(j => j.status === 'waiting').length;
  showBundleJobs();
  toast(n ? `${n} lecture${n === 1 ? ' is' : 's are'} loading in the background${folder ? ` into “${folderName(folder)}”` : ''}. You can keep working.` : 'Those files aren\'t lecture bundles', 6000);
  runBundleQueue();
}
/* one page at a time does the loading, even with LectureFlow open in two tabs */
function withBundleLock(fn, opts = {}){
  return navigator.locks ? navigator.locks.request('lectureflow-bundles', opts, l => l && fn()) : fn();
}
async function runBundleQueue(){
  if (bundleRunning) return;
  bundleRunning = true;
  const next = () => bundleJobs.find(j => j.status === 'waiting');
  try {
    while (next()) await withBundleLock(async () => {
      let j;
      while ((j = next())) await doBundleJob(j);
    });
  } finally { bundleRunning = false; }
  const b = bundleBatch;
  bundleBatch = null;
  showBundleJobs();
  if (b && b.made) toast(`${b.made} lecture${b.made === 1 ? ' is' : 's are'} ready, with ${b.placed} picture${b.placed === 1 ? '' : 's'}`
    + (b.failed ? `. ${b.failed} could not be placed, in: ${b.short.join(', ')} (open them and click “⚠ Fix pictures”)${deadLinks(b.failed, b.dead)}` : '')
    + (b.picked ? `. ${b.picked} with a wrong link ${b.picked === 1 ? 'was' : 'were'} replaced for you: look for “to check” on Home` : '')
    + (bundleJobs.some(j => j.status === 'failed') ? '. Some files could not be loaded, see Home' : ''), 12000);
}
async function doBundleJob(j){
  bundleBatch = bundleBatch || { made: 0, placed: 0, failed: 0, dead: 0, picked: 0, short: [] };
  // already finished before a reload, or by another tab
  if (deckIndex().some(e => e.id === j.id)){ bundleJobs = bundleJobs.filter(x => x !== j); await bundleJobDrop(j); showBundleJobs(); return; }
  j.status = 'working'; j.at = 0; j.of = 0;
  j.tries = (j.tries || 0) + 1;
  await bundleJobKeep(j);
  while (bundleLive) await sleepMs(500);      // let a bundle opened on its own finish first
  showBundleJobs();
  let frame;
  try {
    frame = await bundleFrame();
    const r = await frame.contentWindow.runBundleJob(j.text, (at, of, title) => {
      Object.assign(j, { at: at + 1, of, title: title || j.title });
      showBundleJobs();
    });
    if (!bundleJobs.includes(j)) return;       // cancelled meanwhile
    const d = JSON.parse(r.json);
    d.id = j.id;                               // the job's own id, so a reload can't file it twice
    await saveNewDeck(d, j.folder && folderName(j.folder) ? j.folder : null);
    bundleJobs = bundleJobs.filter(x => x !== j);
    await bundleJobDrop(j);
    bundleBatch.made++; bundleBatch.placed += r.placed; bundleBatch.failed += r.failed; bundleBatch.dead += r.dead; bundleBatch.picked += r.picked;
    if (r.failed) bundleBatch.short.push(d.title);
    addDeckCard(d.id);
  } catch (e){
    console.warn('bundle', j.name, e);
    j.status = 'failed'; j.why = e.message || 'something went wrong';
  } finally {
    if (frame) frame.remove();
    showBundleJobs();
  }
}
/* a fresh hidden copy for every lecture, so nothing piles up in memory */
function bundleFrame(){
  return new Promise((res, rej) => {
    const f = document.createElement('iframe');
    f.className = 'bundle-worker';
    f.inert = true; f.tabIndex = -1; f.setAttribute('aria-hidden', 'true');
    f.src = location.pathname + '?bundle-worker=1';
    const t = setTimeout(() => { f.remove(); rej(new Error('the page took too long to start')); }, 60000);
    f.addEventListener('load', async () => {
      try { await f.contentWindow.bundleWorkerReady; clearTimeout(t); res(f); }
      catch (e){ clearTimeout(t); f.remove(); rej(e); }
    });
    document.body.appendChild(f);
  });
}
/* bundles left over from a page that was closed before they were done */
async function resumeBundles(){
  await withBundleLock(async () => {
    const keys = (await IDB.keys()).filter(k => typeof k === 'string' && k.startsWith(BUNDLE_JOB));
    const left = [];
    for (const k of keys){
      const j = JSON.parse(await IDB.get(k) || 'null');
      if (!j || bundleJobs.some(x => x.id === j.id)) continue;
      left.push({ ...j, title: (parseBundleHtml(j.text).outline.match(/^\s*#\s+(.+)$/m) || [])[1] || j.name,
        ...(j.tries >= 4 ? { status: 'failed', why: 'it stopped several times' } : { status: 'waiting' }) });
    }
    left.sort((a, b) => a.n - b.n);
    bundleJobs.unshift(...left);
    const n = left.filter(j => j.status === 'waiting').length;
    if (n) toast(`Picking up where it left off: ${n} lecture${n === 1 ? '' : 's'} still loading`, 5000);
  }, { ifAvailable: true });
  showBundleJobs();
  runBundleQueue();
}

/* the little counter in the top bar, and a placeholder card per lecture on the home screen */
function bundleJobText(j){
  return j.status === 'failed' ? 'Could not load: ' + j.why
    : j.status === 'waiting' ? 'Waiting its turn'
    : j.of ? `Adding pictures: ${j.at} of ${j.of}` : 'Building the slides…';
}
function showBundleJobs(){
  const chip = $('#bundle-chip'), busy = bundleJobs.filter(j => j.status !== 'failed'), now = busy.find(j => j.status === 'working');
  chip.hidden = !busy.length;
  if (busy.length) chip.textContent = `📦 ${busy.length} lecture${busy.length === 1 ? '' : 's'} loading` + (now && now.of ? ` · picture ${now.at} of ${now.of}` : '');
  const grid = $('#home-grid');
  if ($('#screen-home').hidden) return;
  const show = bundleJobs.filter(j => homeFolder === 'all' || j.folder === homeFolder);
  for (const c of [...grid.querySelectorAll('.bundle-job')]) if (!show.some(j => j.id === c.dataset.job)) c.remove();
  if (show.length){ const none = grid.querySelector('.home-empty'); if (none) none.remove(); }
  let after = null;
  for (const j of show){
    let c = grid.querySelector(`.bundle-job[data-job="${j.id}"]`);
    if (!c){
      c = el('div', 'deck-card bundle-job'); c.dataset.job = j.id;
      c.append(el('div', 'bj-title'), el('div', 'bj-state'), el('div', 'bj-bar'), el('div', 'bj-acts'));
      c.querySelector('.bj-bar').appendChild(el('i'));
      if (after) after.after(c); else grid.prepend(c);
    }
    after = c;
    if (c.dataset.status !== j.status){
      c.dataset.status = j.status;
      const acts = c.querySelector('.bj-acts'); acts.innerHTML = '';
      const add = (label, title, fn) => { const b = el('button', 'btn ghost', '', label); b.type = 'button'; b.title = title; b.addEventListener('click', fn); acts.appendChild(b); };
      if (j.status === 'failed' && j.text) add('Try again', 'Load this bundle again', () => { j.status = 'waiting'; j.tries = 0; showBundleJobs(); runBundleQueue(); });
      add(j.status === 'failed' ? 'Dismiss' : 'Cancel', j.status === 'failed' ? 'Remove this notice' : 'Don\'t load this bundle', () => cancelBundleJob(j));
    }
    c.querySelector('.bj-title').textContent = j.title || j.name;
    c.querySelector('.bj-state').textContent = bundleJobText(j);
    c.querySelector('.bj-bar i').style.width = (j.status === 'working' && j.of ? Math.round(100 * j.at / j.of) : 0) + '%';
  }
}
async function cancelBundleJob(j){
  bundleJobs = bundleJobs.filter(x => x !== j);
  await bundleJobDrop(j);
  showBundleJobs();
  if (!$('#home-grid').children.length) renderDeckGrid();
}

/* ---- course plan pasted from Claude.ai ---- */
function parseCoursePlanText(text){
  let t = String(text || '').replace(/\r\n?/g, '\n');
  const fence = t.match(/```[\w-]*\n([\s\S]*?)```/);
  if (fence) t = fence[1];
  // JSON (the in-app planner's own format) works too
  const j = t.indexOf('{');
  if (j >= 0 && /"plan"\s*:/.test(t)){
    try { const o = JSON.parse(t.slice(j, t.lastIndexOf('}') + 1)); return { course: o.course || {}, plan: o.plan || [] }; } catch (e){}
  }
  const course = {}, plan = [];
  let cur = null;
  for (const raw of t.split('\n')){
    const line = raw.trim();
    if (!line) continue;
    let m;
    if ((m = line.match(/^course\s+objectives?\s*:\s*(.+)$/i))){ course.objectives = m[1].trim(); continue; }
    if ((m = line.match(/^course\s*:\s*(.+)$/i))){ course.title = m[1].trim(); continue; }
    if ((m = line.match(/^schedule\s*:\s*(.+)$/i))){ course.meetings = m[1].trim(); continue; }
    if ((m = line.match(/^(?:\d+)[.)]\s*(.+\|.+)$/))){
      const parts = m[1].split('|').map(x => x.trim());
      const e = { kind: 'lecture', objectives: [] };
      const rest = [];
      for (const p of parts){
        let w;
        if ((w = p.match(/^week\s*(\d+)$/i))) e.week = +w[1];
        else if (/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?$/i.test(p)) e.day = p.slice(0, 3).replace(/^./, c => c.toUpperCase());
        else if ((w = p.match(/^pp?\.?\s*(\d+\s*(?:[-–—]\s*\d+)?)$/i))) e.pages = w[1].replace(/\s+/g, '').replace(/[–—]/g, '-');
        else if (/^(exam|review|break|lecture)$/i.test(p)) e.kind = p.toLowerCase();
        else rest.push(p);
      }
      e.title = rest.join(' · ') || (e.kind === 'lecture' ? 'Lecture' : e.kind);
      if (e.kind === 'lecture' && /\b(midterm|final|exam)\b/i.test(e.title) && !e.pages) e.kind = 'exam';
      plan.push(cur = e);
      continue;
    }
    if (cur && (m = line.match(/^objectives?\s*:\s*(.+)$/i))){ cur.objectives = m[1].split(/\s*;\s*/).map(x => x.replace(/^#?\d+[.)]\s*/, '').trim()).filter(Boolean); continue; }
    if (cur && (m = line.match(/^notes?\s*:\s*(.+)$/i))){ cur.notes = m[1].trim(); continue; }
    if (cur && cur.notes !== undefined) cur.notes += ' ' + line;
  }
  return { course, plan };
}

/* the request to paste into Claude.ai for one lecture */
function lecturePrompt(c, l){
  const i = c.lectures.indexOf(l);
  const prev = c.lectures.slice(0, i).reverse().find(x => x.kind === 'lecture');
  const next = c.lectures.slice(i + 1).find(x => x.kind === 'lecture');
  const pg = parsePages(l.pages);
  return [
    `Write the complete LectureFlow outline for lecture ${i + 1}${c.title ? ' of ' + c.title : ''}: “${l.title}”${l.week ? ` (Week ${l.week}${l.day ? ', ' + l.day : ''})` : ''}.`,
    pg ? `Build it only from ${c.book || 'the textbook'}, pp. ${pg.from}–${pg.to}, and start with the lines “# ${l.title}” and “Reading: ${c.book || 'textbook'}, pp. ${pg.from}–${pg.to}”.` : `Start with the line “# ${l.title}”.`,
    l.objectives && l.objectives.length ? 'Lecture objectives (use exactly these, in this order):\n' + l.objectives.map((o, k) => `#${k + 1}. ${o}`).join('\n') : 'Propose 4 measurable lecture objectives.',
    c.objectives ? 'Course objectives: ' + c.objectives : '',
    l.notes ? 'Emphasis: ' + l.notes : '',
    prev ? `The previous lecture was “${prev.title}”; connect back to it briefly.` : 'This is the first lecture of the course.',
    next ? `The next lecture is “${next.title}”; end with a hook toward it.` : '',
  ].filter(Boolean).join('\n\n');
}

async function copyText(text, what){
  try { await navigator.clipboard.writeText(text); toast(`${what} copied: paste it into Claude`, 5000); return true; }
  catch (e){
    showCaiText(what, text);   // clipboard blocked: show it to copy by hand
    return false;
  }
}

/* ---- dialogs ---- */
function showCaiText(title, text, steps){
  $('#cai-title').textContent = title;
  $('#cai-steps').hidden = !steps;
  $('#cai-text').value = text;
  $('#cai-modal').showModal();
  $('#cai-text').select();
}
function openClaudeAiInstructions(){
  showCaiText('Instructions for Claude.ai', claudeAiInstructions(), true);
}
let pasteMode = null;    // { kind: 'plan' } | { kind: 'lecture', lectureId }
function openPasteModal(mode){
  pasteMode = mode;
  const c = courseCur;
  const l = mode.kind === 'lecture' ? c.lectures.find(x => x.id === mode.lectureId) : null;
  $('#paste-title').textContent = l ? `Paste the outline for “${l.title}”` : 'Paste a course plan from Claude';
  $('#paste-sub').textContent = l
    ? 'Paste Claude\'s whole reply (or just the outline). It is built here with no API calls: the lecture look, your About-me slide and the recap slides are added, and the deck is linked to this lecture.'
    : 'Paste Claude\'s whole reply (or just the plan). It replaces the plan on the right; lectures you have already built stay linked when their titles match.';
  $('#paste-fill-row').hidden = !l;
  $('#paste-text').value = '';
  $('#paste-status').hidden = true;
  $('#paste-modal').showModal();
  $('#paste-text').focus();
}
async function runPaste(){
  const text = $('#paste-text').value;
  const st = $('#paste-status');
  const say = (m, err) => { st.hidden = false; st.textContent = m; st.classList.toggle('err', !!err); };
  if (!text.trim()){ say('Paste something first', true); return; }
  const c = courseCur;
  if (pasteMode.kind === 'plan'){
    const res = parseCoursePlanText(text);
    if (!res.plan.length){ say('No plan entries found. Each entry should look like “1. Week 1 | Mon | Title | pp. 45-62”.', true); return; }
    const n = res.plan.length;
    courseApply(c, res);
    c.chat.push({ role: 'claude', text: `(Plan pasted from Claude.ai: ${n} entries.)` });
    putCourse(c);
    $('#paste-modal').close();
    renderCourse();
    toast(`Plan updated: ${n} entries`);
    return;
  }
  const l = c.lectures.find(x => x.id === pasteMode.lectureId);
  if (!l){ say('That lecture is no longer in the plan', true); return; }
  const deck = await buildPastedLecture(text, { courseLink: { courseId: c.id, lectureId: l.id }, fill: $('#paste-fill').checked });
  if (!deck){ say('No slides found. Paste the outline Claude wrote (it starts with “# Title”).', true); return; }
  $('#paste-modal').close();
}

/* ================= home screen (decks + folders) ================= */

let homeFolder = 'all';   // 'all' | folder id
let homeSort = settings.homeSort || 'recent';   // 'recent' | 'number' | 'name'
const homeSelected = new Set();   // deck ids checked for bulk actions on the home screen

/* pull a lecture number out of a title — e.g. "#11_flightless birds" or
   "11. Flightless birds" → 11. Prefers a number at the very start (after an
   optional #), else the first number anywhere; untitled/unnumbered sort last. */
function deckNum(title){
  const t = String(title || '');
  const m = t.match(/^\s*#?\s*(\d+)/) || t.match(/(\d+)/);
  return m ? parseInt(m[1], 10) : Infinity;
}

function sortDecks(arr){
  const a = arr.slice();   // never mutate the stored index
  if (homeSort === 'number'){
    a.sort((x, y) => {
      const nx = deckNum(x.title), ny = deckNum(y.title);
      if (nx !== ny) return nx - ny;
      return String(x.title || '').localeCompare(String(y.title || ''), undefined, { numeric: true });
    });
  } else if (homeSort === 'name'){
    a.sort((x, y) => String(x.title || '').localeCompare(String(y.title || ''), undefined, { numeric: true }));
  }
  // 'recent' → leave as stored (the index is already most-recently-updated first)
  return a;
}

function updateBulkBar(){
  const btn = $('#btn-bulk-delete');
  if (!btn) return;
  // drop any ids that no longer exist
  const live = new Set(deckIndex().map(e => e.id));
  for (const id of [...homeSelected]) if (!live.has(id)) homeSelected.delete(id);
  const n = homeSelected.size;
  btn.hidden = n === 0;
  btn.textContent = `🗑 Delete selected (${n})`;
  const mv = $('#bulk-move'), shown = shownSelection().length;
  if (mv){
    mv.hidden = !shown;
    mv.innerHTML = '';
    mv.appendChild(new Option(`📁 Move selected (${shown}) to…`, ''));
    for (const f of folders()) mv.appendChild(new Option(f.name, f.id));
    mv.appendChild(new Option('No folder', 'none'));
  }
  const po = $('#bulk-poster');
  if (po){
    po.hidden = !shown;
    po.innerHTML = '';
    po.appendChild(new Option(`◧ Poster look (${shown})…`, ''));
    po.appendChild(new Option('Turn on, a color for each lecture', 'auto'));
    for (const o of $('#look-color').options) po.appendChild(new Option(`Turn on, all ${o.text.toLowerCase()}`, o.value));
    po.appendChild(new Option('Turn off', 'off'));
  }
  const sl = $('#btn-bulk-slides');
  if (sl){ sl.hidden = !shown; sl.textContent = `⬇ PDF + HTML (${shown})`; }
  const acc = $('#btn-bulk-access');
  if (acc){ acc.hidden = n === 0; acc.textContent = `♿ Accessible export (${n})`; }
}

function renderHome(){
  renderFolderList();
  renderDeckGrid();
  updateBulkBar();
}

function renderFolderList(){
  const list = $('#folder-list');
  list.innerHTML = '';
  const idx = deckIndex();
  const fs = folders();
  const mk = (id, name, count) => {
    const li = el('li', homeFolder === id ? 'current' : '');
    li.appendChild(el('span', '', '', name));
    li.appendChild(el('span', 'fl-count', '', String(count)));
    if (id !== 'all'){
      const del = el('span', 'fl-del', '', '✕');
      del.title = 'Delete folder (decks are kept, just unfiled)';
      del.addEventListener('click', ev => {
        ev.stopPropagation();
        if (!confirm(`Delete folder “${name}”? The decks inside are kept and moved to All decks.`)) return;
        saveFolders(folders().filter(f => f.id !== id));
        const all = deckIndex();
        all.forEach(e => { if (e.folder === id) e.folder = null; });
        saveIndex(all);
        if (homeFolder === id) homeFolder = 'all';
        renderHome();
      });
      li.appendChild(del);
    }
    li.addEventListener('click', () => { homeFolder = id; renderHome(); });
    // accept decks dragged onto a folder
    li.addEventListener('dragover', ev => { if (ev.dataTransfer.types.includes('text/lf-deck')){ ev.preventDefault(); li.classList.add('drop-target'); } });
    li.addEventListener('dragleave', () => li.classList.remove('drop-target'));
    li.addEventListener('drop', ev => {
      ev.preventDefault(); li.classList.remove('drop-target');
      const ids = ev.dataTransfer.getData('text/lf-deck').split('\n').filter(Boolean);
      if (ids.length) moveDecksToFolder(ids, id === 'all' ? null : id);
    });
    list.appendChild(li);
  };
  mk('all', 'All decks', idx.length);
  for (const f of fs) mk(f.id, f.name, idx.filter(e => e.folder === f.id).length);
}

/* the folder open on the home screen, or null for All decks */
function folderHere(){ return homeFolder !== 'all' && folderName(homeFolder) ? homeFolder : null; }
function folderName(id){ const f = folders().find(x => x.id === id); return f ? f.name : null; }

function moveDecksToFolder(ids, folderId){
  const idx = deckIndex(), hit = idx.filter(e => ids.includes(e.id));
  if (!hit.length) return;
  hit.forEach(e => { e.folder = folderId; homeSelected.delete(e.id); });
  saveIndex(idx);
  renderHome();
  const what = hit.length > 1 ? `${hit.length} decks moved` : 'Moved';
  toast(folderId ? `${what} to “${folderName(folderId)}”` : hit.length > 1 ? `${hit.length} decks taken out of their folders` : 'Taken out of its folder');
}
/* ticked decks that are on show (a tick in another folder shouldn't be swept along unseen) */
function shownSelection(){
  return deckIndex().filter(e => homeSelected.has(e.id) && (homeFolder === 'all' || e.folder === homeFolder)).map(e => e.id);
}

function shownDecks(){
  const idx = deckIndex();
  return sortDecks(homeFolder !== 'all' ? idx.filter(e => e.folder === homeFolder) : idx);
}
/* slip one new card into the grid without redrawing it (a drag or an open menu isn't interrupted) */
function addDeckCard(id){
  if ($('#screen-home').hidden) return;
  renderFolderList();
  const list = shownDecks(), at = list.findIndex(e => e.id === id), grid = $('#home-grid');
  if (at < 0) return;
  const next = list.slice(at + 1).map(e => grid.querySelector(`.deck-card[data-id="${e.id}"]`)).find(Boolean);
  grid.insertBefore(deckCard(list[at]), next || null);
}

function renderDeckGrid(){
  const grid = $('#home-grid');
  grid.innerHTML = '';
  $('#home-title').textContent = homeFolder === 'all' ? 'All decks' : (folderName(homeFolder) || 'Folder');
  const idx = shownDecks();
  if (!idx.length){
    grid.appendChild(el('div', 'home-empty', '',
      homeFolder === 'all' ? 'No decks yet. Click “＋ New deck” to paste an outline.'
                           : 'This folder is empty. Drag a deck here, or use a card’s folder menu.'));
    showBundleJobs();
    return;
  }
  for (const e of idx) grid.appendChild(deckCard(e));
  showBundleJobs();
}

function deckCard(entry){
  const card = el('div', 'deck-card');
  card.dataset.id = entry.id;
  card.draggable = true;
  card.addEventListener('dragstart', ev => {
    // grabbing one of the ticked decks brings the others with it
    const sel = shownSelection(), ids = sel.includes(entry.id) ? sel : [entry.id];
    ev.dataTransfer.setData('text/lf-deck', ids.join('\n'));
    ev.dataTransfer.effectAllowed = 'move';
    if (ids.length > 1){
      const tag = el('div', 'drag-count', '', `${ids.length} decks`);
      document.body.appendChild(tag);
      ev.dataTransfer.setDragImage(tag, 12, 12);
      setTimeout(() => tag.remove(), 0);
    }
  });
  if (entry.starred) card.classList.add('starred');
  const thumb = el('div', 'dc-thumb');
  loadDeck(entry.id).then(d => {
    if (d && d.slides && d.slides.length){
      // scale the full slide down to the thumb's real width; position it
      // absolutely so its 1280x720 layout box doesn't inflate the card height
      const tw = thumb.clientWidth || 260;
      const scale = tw / SLIDE_W;
      const scaleWrap = el('div', '', `position:absolute;top:0;left:0;transform:scale(${scale});transform-origin:top left;width:${SLIDE_W}px;height:${SLIDE_H}px;pointer-events:none;`);
      scaleWrap.appendChild(renderSlide(d.slides[0], d, { index: 0, total: d.slides.length }));
      thumb.appendChild(scaleWrap);
      const miss = missingCount(d), look = toCheck(d).length;
      if (miss || look){
        const tag = el('span', 'dc-missing', '', '⚠ ' + [miss ? `${miss} missing picture${miss === 1 ? '' : 's'}` : '', look ? `${look} to check` : ''].filter(Boolean).join(', '));
        tag.title = 'Open this deck, then click the ⚠ button at the lower left'; thumb.appendChild(tag);
      }
    }
  });
  const star = el('button', 'dc-star' + (entry.starred ? ' on' : ''), '', entry.starred ? '★' : '☆');
  star.type = 'button';
  star.title = entry.starred
    ? 'Starred — this deck feeds your taste profile. Click to unstar.'
    : 'Star this finished deck to teach your evolving taste profile';
  star.addEventListener('click', ev => { ev.stopPropagation(); toggleStar(entry.id); });
  thumb.appendChild(star);
  // selection checkbox for bulk delete
  const selWrap = el('label', 'dc-select');
  selWrap.title = 'Tick several decks to move, export or delete them together';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = homeSelected.has(entry.id);
  if (cb.checked) card.classList.add('selected');
  selWrap.addEventListener('click', ev => ev.stopPropagation());
  cb.addEventListener('change', () => {
    if (cb.checked) homeSelected.add(entry.id); else homeSelected.delete(entry.id);
    card.classList.toggle('selected', cb.checked);
    updateBulkBar();
  });
  selWrap.appendChild(cb);
  thumb.appendChild(selWrap);
  card.appendChild(thumb);
  const body = el('div', 'dc-body');
  body.appendChild(el('div', 'dc-title', '', entry.title || 'Untitled deck'));
  body.appendChild(el('div', 'dc-meta', '',
    `${entry.count} slide${entry.count === 1 ? '' : 's'} · ${new Date(entry.updated).toLocaleDateString()}`));
  card.appendChild(body);
  // a lecture whose pictures are still arriving is opened live, not from its half-done saved copy
  const open = async () => { const dk = bundleLive && bundleLive.id === entry.id ? bundleLive : await loadDeck(entry.id); if (dk) openDeck(dk); else toast('Could not load that deck'); };
  thumb.addEventListener('click', open);
  body.addEventListener('click', open);

  const actions = el('div', 'dc-actions');
  const mkBtn = (label, cls, title, fn) => {
    const b = el('button', 'btn ' + cls, '', label); b.type = 'button'; b.title = title;
    b.addEventListener('click', ev => { ev.stopPropagation(); fn(); });
    return b;
  };
  actions.appendChild(mkBtn('Open', 'primary', 'Open this deck', open));
  actions.appendChild(mkBtn('Copy', 'ghost', 'Duplicate this deck', () => copyDeck(entry.id)));
  actions.appendChild(mkBtn('Download', 'ghost', 'Download as a .json project', () => downloadDeck(entry.id)));
  actions.appendChild(mkBtn('Template', 'ghost', 'Save this deck as a reusable template (structure + layouts, content blanked)', async () => {
    const d = await loadDeck(entry.id);
    if (!d) return;
    const name = (prompt('Template name:', d.title || 'Template') || '').trim();
    if (name) saveTemplate(d, name);
  }));
  actions.appendChild(mkBtn('✕', 'ghost danger', 'Delete this deck', async () => {
    if (!confirm(`Delete “${entry.title}”? This cannot be undone.`)) return;
    await deleteDeck(entry.id);
    if (state.deck && state.deck.id === entry.id) state.deck = null;
    renderHome();
  }));
  // move-to-folder select
  const sel = document.createElement('select');
  sel.title = 'Move to folder';
  sel.appendChild(new Option('No folder', ''));
  for (const f of folders()) sel.appendChild(new Option(f.name, f.id));
  sel.value = entry.folder || '';
  sel.addEventListener('click', ev => ev.stopPropagation());
  sel.addEventListener('change', () => moveDecksToFolder([entry.id], sel.value || null));
  actions.appendChild(sel);
  card.appendChild(actions);
  return card;
}

async function copyDeck(id){
  const d = await loadDeck(id);
  if (!d) return;
  const copy = JSON.parse(JSON.stringify(d));
  copy.id = uid();
  copy.title = (d.title || 'Untitled deck') + ' (copy)';
  delete copy.driveFileId;
  await putDeck(copy);
  const idx = deckIndex();
  const src = idx.find(e => e.id === id);
  idx.unshift({ id: copy.id, title: copy.title, updated: Date.now(), count: copy.slides.length,
                folder: src ? (src.folder || null) : null });
  saveIndex(idx);
  renderHome();
  toast('Deck copied');
}

async function downloadDeck(id){
  if (!await picturesReady([id])) return;
  const d = await loadDeck(id);
  if (!d) return;
  downloadText(safeName(d.title) + '.lectureflow.json', JSON.stringify(d, null, 2), 'application/json');
}

/* ================= deck templates ================= */

function templates(){
  try { return JSON.parse(localStorage.getItem(LS.templates) || '[]'); }
  catch (e) { return []; }
}
function saveTemplates(arr){ localStorage.setItem(LS.templates, JSON.stringify(arr)); }

const TPL_PH = { headline: 'Headline', point: 'Point', callout: 'Key stat or quote', text: 'Text' };

/* clone a deck into a reusable skeleton: keep structure, slide types, layouts,
   palette, and recurring elements, but blank the content to placeholders and
   drop images/backgrounds so templates stay small */
function deckToTemplate(deck, name){
  const t = JSON.parse(JSON.stringify(deck));
  t.id = uid();
  t.template = true;
  t.name = (name || deck.title || 'Template').trim();
  t.title = ''; t.presenter = ''; t.date = '';
  t.background = null;
  (t.overlays || []).forEach(o => { o.id = uid(); if (o.text) o.text = TPL_PH.text; });
  for (const s of t.slides){
    s.id = uid();
    s.headline = s.headline ? TPL_PH.headline : '';
    s.callout  = s.callout  ? TPL_PH.callout  : '';
    s.figure = ''; s.notes = '';
    s.images = [];
    (s.annotations || []).forEach((a, i) => {
      a.id = uid(); a.text = TPL_PH.point + ' ' + (i + 1); a.full = a.text;
    });
    (s.texts || []).forEach(tx => { tx.id = uid(); if (tx.text) tx.text = TPL_PH.text; });
  }
  return t;
}

/* instantiate a fresh editable deck from a template, regenerating every id so
   two decks started from the same template never collide */
function templateToDeck(tpl){
  const d = JSON.parse(JSON.stringify(tpl));
  delete d.template; delete d.name;
  d.id = uid();
  (d.overlays || []).forEach(o => { o.id = uid(); });
  for (const s of d.slides){
    s.id = uid();
    (s.annotations || []).forEach(a => { a.id = uid(); });
    (s.texts || []).forEach(tx => { tx.id = uid(); });
  }
  return migrateDeck(d);
}

function saveTemplate(deck, name){
  const arr = templates();
  arr.unshift(deckToTemplate(deck, name));
  saveTemplates(arr);
  toast('Saved as template');
}
function deleteTemplate(id){ saveTemplates(templates().filter(t => t.id !== id)); }

const BUILTIN_TEMPLATE_OUTLINES = [
  { name: 'Taxon / topic overview', outline: `# Topic overview
Design: ocean, calm
1. TYPE: title
   HEADLINE: Topic

2. TYPE: roadmap
   HEADLINE: Today's journey
   POINTS:
   - First theme
   - Second theme
   - Third theme

3. TYPE: section
   HEADLINE: First theme

4. TYPE: content
   HEADLINE: Key idea
   POINTS:
   - Point one
   - Point two
   - Point three
   CALLOUT: A memorable stat or quote
   FIGURE: the central image for this idea

5. TYPE: takeaway
   HEADLINE: The one thing to remember
   POINTS:
   - recap a
   - recap b` },
  { name: 'Compare & contrast', outline: `# A vs B
Design: slate, minimal
1. TYPE: title
   HEADLINE: A vs B

2. TYPE: content
   HEADLINE: Two ways to look at it
   LAYOUT: comparison
   POINTS:
   - First side, point one
   - First side, point two
   - Second side, point one
   - Second side, point two
   FIGURE: an image that frames the comparison

3. TYPE: content
   HEADLINE: Why it matters
   POINTS:
   - Point one
   - Point two
   - Point three
   CALLOUT: A memorable stat or quote
   FIGURE: the central image for this idea

4. TYPE: takeaway
   HEADLINE: The one thing to remember
   POINTS:
   - recap a
   - recap b` },
  { name: 'Process / lifecycle', outline: `# How it happens, step by step
Design: forest, calm
1. TYPE: title
   HEADLINE: How it happens, step by step

2. TYPE: content
   HEADLINE: The stages
   LAYOUT: timeline
   POINTS:
   - Stage one
   - Stage two
   - Stage three
   - Stage four
   FIGURE: an image that frames the whole process

3. TYPE: content
   HEADLINE: A closer look
   POINTS:
   - Point one
   - Point two
   - Point three
   CALLOUT: A memorable stat or quote
   FIGURE: the central image for this idea

4. TYPE: takeaway
   HEADLINE: The one thing to remember
   POINTS:
   - recap a
   - recap b` },
];

function builtinTemplates(){
  return BUILTIN_TEMPLATE_OUTLINES.map(b => {
    const t = deckToTemplate(parseOutline(b.outline), b.name);
    t.id = 'builtin:' + b.name;
    t.builtin = true;
    return t;
  });
}
function allTemplates(){ return [...builtinTemplates(), ...templates()]; }

function newFolder(){
  const name = (prompt('Folder name (e.g. “Biology 101”):') || '').trim();
  if (!name) return;
  const fs = folders();
  const f = { id: uid(), name };
  fs.push(f);
  saveFolders(fs);
  homeFolder = f.id;
  renderHome();
}

function importDeckFile(file){
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const d = migrateDeck(JSON.parse(reader.result));
      if (!d || !Array.isArray(d.slides)) throw new Error('not a deck');
      d.id = uid();
      openDeck(d);
      toast('Deck imported');
    } catch (e) { toast('That file is not a LectureFlow deck'); }
  };
  reader.readAsText(file);
}

function openDeck(deck){
  // flush any pending debounced save of the deck we're leaving — otherwise a
  // save scheduled just before switching decks would land on `deck` instead
  // and the previous deck's last edit would never reach storage
  if (state.deck && state.deck !== deck) save.flush();
  migrateDeck(deck);
  state.deck = deck;
  state.cur = 0;
  state.sel = null;
  panelSeedFor = null;
  saveStatus = 'ok';
  $('#deck-title').value = deck.title || '';
  showScreen('editor');
  updateSaveBtn();
  updateCourseBackBtn();
  renderRail();
  selectSlide(0);
  showBgCurrent();
  saveDeckNow();
  measureSoon();
  // backfill the light/dark text choice for decks saved before brightness sampling existed
  if (deck.background && deck.background.src && deck.background.dark === undefined){
    imageAvgLum(deck.background.src).then(lum => {
      if (state.deck !== deck) return;
      deck.background.dark = lum < 0.5;
      refreshAll();
    });
  }
}

function renderDecksModal(){
  const list = $('#decks-list');
  list.innerHTML = '';
  const idx = deckIndex();
  if (!idx.length){
    list.appendChild(el('li', '', 'border:none;color:#93a4b8;', 'No saved decks yet.'));
    return;
  }
  for (const e of idx){
    const li = el('li', state.deck && e.id === state.deck.id ? 'current' : '');
    const name = el('span', 'dk-name', '', e.title || 'Untitled deck');
    name.addEventListener('click', () => {
      const d = loadDeck(e.id);
      if (!d){ toast('That deck could not be loaded'); return; }
      $('#decks-modal').close();
      openDeck(d);
    });
    li.appendChild(name);
    li.appendChild(el('span', 'dk-meta', '', `${e.count} slides · ${new Date(e.updated).toLocaleDateString()}`));
    const del = el('button', 'btn small danger', '', '✕');
    del.type = 'button';
    del.title = 'Delete deck';
    del.addEventListener('click', () => {
      if (!confirm(`Delete “${e.title}”? This cannot be undone.`)) return;
      deleteDeck(e.id);
      if (state.deck && state.deck.id === e.id){ state.deck = null; showScreen('outline'); }
      renderDecksModal();
    });
    li.appendChild(del);
    list.appendChild(li);
  }
}

function renderTemplatesModal(){
  const list = $('#templates-list');
  list.innerHTML = '';
  for (const t of allTemplates()){
    const li = el('li');
    const name = el('span', 'dk-name', '', t.name || 'Template');
    name.addEventListener('click', () => {
      $('#templates-modal').close();
      openDeck(templateToDeck(t));
      toast(`Started a deck from “${t.name}”`);
    });
    li.appendChild(name);
    li.appendChild(el('span', 'dk-meta', '', `${t.slides.length} slide${t.slides.length === 1 ? '' : 's'}${t.builtin ? ' · built-in' : ''}`));
    const use = el('button', 'btn small primary', '', 'Use');
    use.type = 'button';
    use.addEventListener('click', () => {
      $('#templates-modal').close();
      openDeck(templateToDeck(t));
      toast(`Started a deck from “${t.name}”`);
    });
    li.appendChild(use);
    if (!t.builtin){
      const del = el('button', 'btn small danger', '', '✕');
      del.type = 'button';
      del.title = 'Delete template';
      del.addEventListener('click', () => {
        if (!confirm(`Delete template “${t.name}”? This cannot be undone.`)) return;
        deleteTemplate(t.id);
        renderTemplatesModal();
      });
      li.appendChild(del);
    }
    list.appendChild(li);
  }
}

function wireUI(){
  // outline screen
  $('#btn-outline-sample').addEventListener('click', () => { $('#outline-text').value = SAMPLE_OUTLINE; });
  $('#btn-outline-pdf').addEventListener('click', () => $('#file-outline-pdf').click());
  $('#file-outline-pdf').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) await pdfToOutline(f);
  });
  $('#btn-outline-import').addEventListener('click', () => $('#file-import-pdf').click());
  $('#file-import-pdf').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) await importPresentationPdf(f);
  });
  $('#btn-outline-pptx').addEventListener('click', () => $('#file-outline-pptx').click());
  $('#file-outline-pptx').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) await importPptx(f);
  });
  $('#btn-outline-file').addEventListener('click', () => $('#file-outline').click());
  $('#file-outline').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (f) $('#outline-text').value = await f.text();
    e.target.value = '';
  });
  const dedashBox = $('#outline-dedash');
  if (dedashBox){
    dedashBox.checked = settings.dedashOutline !== false;
    dedashBox.addEventListener('change', () => {
      settings.dedashOutline = dedashBox.checked;
      localStorage.setItem(LS.settings, JSON.stringify(settings));
    });
  }
  $('#btn-outline-build').addEventListener('click', () => {
    const text = $('#outline-text').value;
    if (!text.trim()){ toast('Paste an outline first (or “Load sample”)'); return; }
    // pasted from a Claude.ai chat or typed: code fences, chatter and the Reading line are handled
    buildPastedLecture(text).then(d => { if (!d) toast('No slides found — check the format guide on the right'); });
  });

  // draft from prose
  $('#btn-outline-prose').addEventListener('click', () => {
    $('#prose-key').value = settings.anthropicKey || '';
    proseStatus('');
    $('#prose-modal').showModal();
  });
  $$('input[name="prose-mode"]').forEach(r => r.addEventListener('change', () => {
    $('#prose-ai-opts').hidden = document.querySelector('input[name="prose-mode"]:checked').value !== 'ai';
  }));
  $('#prose-generate').addEventListener('click', async () => {
    const text = $('#prose-text').value.trim();
    if (!text){ proseStatus('Paste some prose first.', true); return; }
    const mode = document.querySelector('input[name="prose-mode"]:checked').value;
    try {
      let outline;
      if (mode === 'ai'){
        const key = $('#prose-key').value.trim();
        if (!key){ proseStatus('Add an API key (or use Quick mode).', true); return; }
        settings.anthropicKey = key; localStorage.setItem(LS.settings, JSON.stringify(settings));
        proseStatus('Asking Claude…');
        outline = await proseToOutlineAI(text, { key, model: $('#prose-model').value.trim() });
      } else {
        outline = proseToOutline(text);
      }
      $('#outline-text').value = outline;
      $('#prose-modal').close();
      toast('Drafted an outline — review it, then Build deck →');
    } catch (e){ proseStatus("Couldn't generate: " + e.message + ' — try Quick mode.', true); }
  });

  // topbar
  $('#deck-title').addEventListener('input', e => {
    if (state.deck){ state.deck.title = e.target.value; save(); }
  });
  $('#btn-outline').addEventListener('click', () => {
    if (state.deck && state.deck.slides.length) $('#outline-text').value = deckToOutline(state.deck);
    showScreen('outline');
  });
  async function goHome(){
    if (state.deck){
      await saveDeckNow();
      if (saveStatus === 'failed'){
        if (!confirm('Could not save your deck.\n\nExport the deck first to keep a copy.\n\nLeave anyway?')) return;
      }
    }
    showScreen('home');
  }
  $('#btn-decks').addEventListener('click', goHome);
  const brand = $('#brand');
  if (brand){ brand.style.cursor = 'pointer'; brand.addEventListener('click', goHome); }

  // Warn before closing/refreshing the tab if the last save failed
  window.addEventListener('beforeunload', e => {
    if (state.deck && saveStatus === 'failed'){
      e.preventDefault();
      e.returnValue = '';
    }
  });
  $('#btn-present').addEventListener('click', startPresent);
  $('#btn-save').addEventListener('click', async () => {
    await saveDeckNow();
    if (saveStatus === 'ok') toast('Saved');
  });

  // home screen
  $('#btn-new-deck').addEventListener('click', () => showScreen('outline'));
  $('#btn-home-pptx').addEventListener('click', () => $('#file-outline-pptx').click());
  $('#btn-home-bundle').addEventListener('click', () => $('#file-bundle').click());
  $('#file-bundle').addEventListener('change', async e => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    // one bundle opens right away, as always; several load in the background
    if (files.length === 1 && !bundleRunning && !bundleLive) await importLectureBundle(files[0]);
    else if (files.length) await queueBundles(files);
  });
  $('#bundle-chip').addEventListener('click', () => $('#btn-decks').click());
  const sortSel = $('#home-sort');
  if (sortSel){
    sortSel.value = homeSort;
    sortSel.addEventListener('change', () => {
      homeSort = sortSel.value;
      settings.homeSort = homeSort;
      localStorage.setItem(LS.settings, JSON.stringify(settings));
      renderDeckGrid();
    });
  }
  $('#btn-new-folder').addEventListener('click', newFolder);
  $('#btn-drive').addEventListener('click', openDriveModal);
  $('#btn-taste').addEventListener('click', openTasteModal);
  $('#taste-refresh').addEventListener('click', refreshTaste);
  $('#bulk-move').addEventListener('change', e => {
    const to = e.target.value;
    if (to) moveDecksToFolder(shownSelection(), to === 'none' ? null : to);
  });
  $('#btn-bulk-slides').addEventListener('click', bulkSlides);
  $('#bulk-poster').addEventListener('change', e => { const how = e.target.value; e.target.value = ''; if (how) bulkPoster(how); });
  $('#btn-bulk-delete').addEventListener('click', async () => {
    const ids = [...homeSelected];
    if (!ids.length) return;
    if (!confirm(`Delete ${ids.length} deck${ids.length === 1 ? '' : 's'}? This cannot be undone.`)) return;
    for (const id of ids){
      await deleteDeck(id);
      if (state.deck && state.deck.id === id) state.deck = null;
    }
    homeSelected.clear();
    renderHome();
    toast(`Deleted ${ids.length} deck${ids.length === 1 ? '' : 's'}`);
  });
  $('#btn-bulk-access').addEventListener('click', async () => {
    const ids = [...homeSelected];
    if (!ids.length) return;
    if (!settings.anthropicKey && !confirm('No Anthropic API key is set, so images will get a generic fallback description instead of an accurate one. Continue anyway?')) return;
    if (!confirm(`Re-describe every image in ${ids.length} deck${ids.length === 1 ? '' : 's'} and download the slides + accessible handout for each (one ZIP)?\n\nThis looks at each image with AI and can take a couple of minutes.`)) return;
    if (!await picturesReady(ids)) return;
    const btn = $('#btn-bulk-access'); btn.disabled = true;
    try { await batchAccessibleExport(ids); }
    catch (e){ toast('Batch export failed — ' + (e.message || 'try again')); }
    finally { btn.disabled = false; }
  });
  $('#btn-import-deck').addEventListener('click', () => $('#file-import').click());
  $('#file-import').addEventListener('change', e => {
    const f = e.target.files[0]; if (f) importDeckFile(f); e.target.value = '';
  });
  $('#btn-batch-outline').addEventListener('click', () => $('#file-outline-batch').click());
  $('#file-outline-batch').addEventListener('change', async e => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const folder = folderHere();
    let made = 0;
    const failed = [];
    for (const f of files){
      const text = await f.text();
      const deck = parseOutline(text);
      if (!deck.slides.length){ failed.push(f.name); continue; }
      if (deck.title === 'Untitled deck') deck.title = f.name.replace(/\.[^.]+$/, '');
      await saveNewDeck(deck, folder);
      made++;
    }
    renderHome();
    if (made) toast(`Built ${made} deck${made === 1 ? '' : 's'} from ${files.length} outline${files.length === 1 ? '' : 's'}`
      + (failed.length ? ` — couldn't parse: ${failed.join(', ')}` : ''));
    else toast(`Couldn't find any slides in ${failed.join(', ')}`);
  });
  $('#btn-from-template').addEventListener('click', () => {
    renderTemplatesModal();
    $('#templates-modal').showModal();
  });

  // export dropdown
  const dd = $('#btn-export').closest('.dropdown');
  $('#btn-export').addEventListener('click', e => { e.stopPropagation(); dd.classList.toggle('open'); });
  document.addEventListener('click', () => dd.classList.remove('open'));
  $('#export-drive').addEventListener('click', () => { dd.classList.remove('open'); state.deck ? exportWhenReady(() => driveSaveDeck()) : driveSaveDeck(); });
  $('#export-pptx').addEventListener('click', () => { dd.classList.remove('open'); exportWhenReady(() => exportPPTX()); });
  // fill-in versions
  [['#exf-proj-pptx', 'projPptx'], ['#exf-proj-pdf', 'projPdf'], ['#exf-pres', 'pres'], ['#exf-guided', 'guided'], ['#exf-full', 'full']]
    .forEach(([id, key]) => $(id).addEventListener('click', () => { dd.classList.remove('open'); exportWhenReady(() => exportFill(key)); }));
  $('#exf-zip').addEventListener('click', () => { dd.classList.remove('open'); exportWhenReady(exportFillAll); });
  $('#fill-view').addEventListener('change', e => { editorFillView = e.target.value; renderEditor(); renderRail(); });
  $('#fill-proj').addEventListener('change', e => { checkpoint(); state.deck.projectorTheme = e.target.value; refreshAll(); });
  $('#fill-pres').addEventListener('change', e => { checkpoint(); state.deck.presenterStyle = e.target.value; refreshAll(); });
  $('#fill-draws').addEventListener('click', () => pickDrawFiles('deck'));
  $('#btn-outline-draws').addEventListener('click', () => pickDrawFiles('pending'));
  $('#paste-draws').addEventListener('click', () => pickDrawFiles('pending'));
  $('#file-draws').addEventListener('change', e => onDrawFilesPicked(e.target.files));
  $('#export-pdf').addEventListener('click', () => { dd.classList.remove('open'); exportWhenReady(exportPDF, { click: true }); });
  $('#export-pdf-file').addEventListener('click', () => { dd.classList.remove('open'); exportWhenReady(exportSlidesPDF); });
  $('#export-html').addEventListener('click', () => { dd.classList.remove('open'); exportWhenReady(exportHTML); });
  $('#export-handout').addEventListener('click', () => { dd.classList.remove('open'); exportWhenReady(exportHandout); });
  $('#export-outline').addEventListener('click', () => {
    dd.classList.remove('open');
    if (!guardDeck()) return;
    downloadText(safeName(state.deck.title) + '.outline.txt', deckToOutline(state.deck), 'text/plain');
  });

  // settings
  $('#btn-settings').addEventListener('click', () => {
    $('#set-unsplash').value = settings.unsplashKey || '';
    $('#set-pexels').value = settings.pexelsKey || '';
    $('#set-pixabay').value = settings.pixabayKey || '';
    $('#set-removebg').value = settings.removebgKey || '';
    $('#set-photoroom').value = settings.photoroomKey || '';
    $('#set-anthropic').value = settings.anthropicKey || '';
    $('#set-ai-model').value = aiModel();
    $('#set-google-key').value = settings.googleKey || '';
    $('#set-google-cx').value = settings.googleCx || '';
    $('#set-serper').value = settings.serperKey || '';
    $('#set-bing').value = settings.bingKey || '';
    $('#set-brave').value = settings.braveKey || '';
    $('#set-drive-client-id').value = settings.driveClientId || '';
    $('#set-dedash-export').checked = settings.dedashExport !== false;
    $('#settings-modal').showModal();
  });
  $('#set-save').addEventListener('click', () => {
    settings.unsplashKey = $('#set-unsplash').value.trim();
    settings.pexelsKey = $('#set-pexels').value.trim();
    settings.pixabayKey = $('#set-pixabay').value.trim();
    settings.removebgKey = $('#set-removebg').value.trim();
    settings.photoroomKey = $('#set-photoroom').value.trim();
    settings.anthropicKey = $('#set-anthropic').value.trim();
    settings.aiModel = $('#set-ai-model').value;
    settings.googleKey = $('#set-google-key').value.trim();
    settings.googleCx = $('#set-google-cx').value.trim();
    settings.serperKey = $('#set-serper').value.trim();
    settings.bingKey = $('#set-bing').value.trim();
    settings.braveKey = $('#set-brave').value.trim();
    const prevDriveId = settings.driveClientId;
    settings.driveClientId = $('#set-drive-client-id').value.trim();
    settings.dedashExport = $('#set-dedash-export').checked;
    if (settings.driveClientId !== prevDriveId){ _driveToken = null; _driveTokenClient = null; _driveFolderId = null; }
    localStorage.setItem(LS.settings, JSON.stringify(settings));
    $('#settings-modal').close();
    toast('Settings saved');
  });

  // canvas toolbar
  $('#type-select').addEventListener('change', e => {
    const s = cur(); if (!s) return;
    checkpoint();
    s.type = e.target.value;
    refreshAll();
  });
  $('#theme-select').addEventListener('change', e => {
    const s = cur(); if (!s) return;
    checkpoint();
    s.theme = e.target.value || null;
    refreshAll();
  });
  $('#btn-check').addEventListener('click', openDeckCheck);
  $('#btn-vary').addEventListener('click', varyLayouts);
  $('#btn-poster').addEventListener('click', togglePoster);
  $('#look-color').addEventListener('change', e => {
    if (!state.deck || !state.deck.look) return;
    checkpoint(); state.deck.lookColor = e.target.value; refreshAll(); renderLayoutPanel();
  });
  $('#btn-relayout').addEventListener('click', () => {
    const s = cur(); if (!s) return;
    if (state.deck.look && (!s.look || s.look.kind !== 'plain')){ posterSlide(s, s.look && s.look.kind).then(() => toast('Re-arranged')); return; }
    checkpoint();
    restoreArrangement(s);
    s.annotations.forEach(a => { a.x = a.y = null; });
    if (isFillLayout(s)){
      // every spot's image back into its own zone; any extra images after them
      const used = new Set();
      for (const t of fillTargets(s)){
        const im = targetImage(s, t);
        if (!im || used.has(im.id)) continue;
        Object.assign(im, t.kind === 'inset' ? { ...t.zone } : fitRect(im.w, im.h, t.zone));
        used.add(im.id);
      }
      const zones = effContentLayout(s) === 'scene' ? sceneZonesFor(s) : [];
      let k = s.annotations.length;
      if (zones.length) s.images.forEach(im => { if (!used.has(im.id)) Object.assign(im, fitRect(im.w, im.h, zones[k++ % zones.length])); });
      refreshAll();
      toast('Re-arranged');
      return;
    }
    const imgs = s.images;
    // a content slide with several images gets tiled into a clean grid;
    // otherwise fall back to the per-slide default placement
    const tile = (s.type === 'content' && imgs.length >= 2) ? galleryZones(imgs.length) : null;
    s.images = [];
    imgs.forEach((im, i) => {
      Object.assign(im, tile ? fitRect(im.w, im.h, tile[i] || tile[tile.length - 1])
                             : defaultImagePlacement(s, im.w, im.h));
      s.images.push(im);
    });
    refreshAll();
    toast(tile ? `Arranged ${imgs.length} images into a grid` : 'Layout reset');
  });
  $('#btn-smart-trim').addEventListener('click', () => { const s = cur(); if (s) smartTrimSlide(s); });
  $('#btn-add-label').addEventListener('click', () => {
    const s = cur(); if (!s) return;
    checkpoint();
    const newAnn = { id: uid(), text: 'Label', full: '', x: null, y: null };
    s.annotations.push(newAnn);
    refreshAll();
    requestAnimationFrame(() => {
      const ed = document.querySelector(`[data-edit="ann:${newAnn.id}"]`);
      if (!ed) return;
      try { ed.contentEditable = 'plaintext-only'; } catch (err) { ed.contentEditable = 'true'; }
      ed.focus();
      const r = document.createRange(); r.selectNodeContents(ed);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    });
  });
  $('#sel-front').addEventListener('click', () => { checkpoint(); reorderImage(+1); });
  $('#sel-back').addEventListener('click', () => { checkpoint(); reorderImage(-1); });
  $('#sel-delete').addEventListener('click', () => { checkpoint(); deleteSelected(); });
  ['left', 'center', 'right'].forEach(a => {
    $('#sel-align-' + a).addEventListener('click', () => {
      const s = cur();
      const infos = s && selectedInfos(s);
      if (!infos || !infos.length || !infos.every(i => i.isText)) return;
      checkpoint();
      infos.forEach(i => i.obj.align = a);
      commitChange();
      refreshAll();
    });
  });
  // text colour applies to text elements and to arrows
  const colorable = i => i.isText || i.isArrow || i.isShape;
  let colorCheckpointed = false;
  $('#sel-color').addEventListener('pointerdown', () => { colorCheckpointed = false; });
  $('#sel-color').addEventListener('input', () => {
    const s = cur();
    const infos = s && selectedInfos(s);
    if (!infos || !infos.length || !infos.every(colorable)) return;
    if (!colorCheckpointed){ checkpoint(); colorCheckpointed = true; }
    infos.forEach(i => i.obj.color = $('#sel-color').value);
    renderEditor();
    renderRail();
  });
  $('#sel-color').addEventListener('change', () => {
    const s = cur();
    const infos = s && selectedInfos(s);
    if (!infos || !infos.length) return;
    commitChange();
  });
  $('#sel-color-reset').addEventListener('click', () => {
    const s = cur();
    const infos = s && selectedInfos(s);
    if (!infos || !infos.length || !infos.every(colorable)) return;
    checkpoint();
    infos.forEach(i => delete i.obj.color);
    commitChange();
    refreshAll();
  });
  let bgCheckpointed = false;
  $('#sel-bg').addEventListener('pointerdown', () => { bgCheckpointed = false; });
  $('#sel-bg').addEventListener('input', () => {
    const s = cur();
    const infos = s && selectedInfos(s);
    if (!infos || !infos.length || !infos.every(i => i.isText)) return;
    if (!bgCheckpointed){ checkpoint(); bgCheckpointed = true; }
    infos.forEach(i => i.obj.bg = $('#sel-bg').value);
    renderEditor();
    renderRail();
  });
  $('#sel-bg').addEventListener('change', () => {
    const s = cur();
    const infos = s && selectedInfos(s);
    if (!infos || !infos.length) return;
    commitChange();
  });
  $('#sel-bg-clear').addEventListener('click', () => {
    const s = cur();
    const infos = s && selectedInfos(s);
    if (!infos || !infos.length || !infos.every(i => i.isText)) return;
    checkpoint();
    infos.forEach(i => delete i.obj.bg);
    commitChange();
    refreshAll();
  });
  $('#sel-chip').addEventListener('click', () => {
    const s = cur();
    if (!s || $('#sel-chip').disabled) return;
    const info = selInfo(s, state.sel);
    if (!info) return;
    checkpoint();
    // cycle: dark box → beige box → plain text → dark box
    const isCallout = info.type === 'box' && info.key === 'callout';
    const plainNow = isCallout ? effBottomStyle(s, state.deck) === 'open' : effLabelStyle(s, state.deck, info.obj) === 'plain';
    info.obj.chip = plainNow ? 'dark' : info.obj.chip === 'light' ? 'plain' : 'light';
    commitChange();
    refreshAll();
  });
  $('#sel-role').addEventListener('change', async () => {
    const s = cur();
    const info = s && selInfo(s, state.sel);
    if (!info || !info.isImg) return;
    checkpoint();
    const im = info.obj, role = $('#sel-role').value;
    im.oval = role === 'place';
    im.border = role === 'evidence';
    if (role === 'organism'){
      if (im.cutSrc) im.cutout = true;
      else { im.cutout = false; await applyCutout(im); }   // computes the cut-out and turns it on
    } else im.cutout = false;
    commitChange();
    refreshAll();
  });
  $('#btn-bottom-lines').addEventListener('click', writeBottomLines);
  $('#btn-roots').addEventListener('click', writeRootsSay);
  $('#btn-add-ring').addEventListener('click', () => {
    const s = cur(); if (!s) return;
    checkpoint();
    s.rings = s.rings || [];
    const r = { id: uid(), x: 540, y: 250, w: 200, h: 200, color: '#ffffff', width: 5 };
    s.rings.push(r);
    state.sel = 'ring:' + r.id;
    refreshAll();
  });
  $('#btn-add-story-arrow').addEventListener('click', () => {
    const s = cur(); if (!s) return;
    checkpoint();
    s.arrows = s.arrows || [];
    const a = { id: uid(), from: { x: 460, y: 420 }, to: { x: 760, y: 420 }, bend: -110, style: 'story' };
    s.arrows.push(a);
    state.sel = 'arrow:' + a.id;
    refreshAll();
  });
  $('#sel-arrow-style').addEventListener('change', () => {
    const s = cur();
    const info = s && selInfo(s, state.sel);
    if (!info || info.type !== 'arrow') return;
    checkpoint();
    if ($('#sel-arrow-style').value === 'story'){ info.obj.style = 'story'; delete info.obj.width; }
    else { delete info.obj.style; delete info.obj.width; }
    delete info.obj.color;
    commitChange();
    refreshAll();
  });
  $('#bg-carry-roots').addEventListener('change', () => {
    if (!guardDeck()) return;
    checkpoint();
    state.deck.carryRoots = $('#bg-carry-roots').checked;
    refreshAll();
  });
  // lecture planner + series + About-me
  $('#btn-plan').addEventListener('click', openPlanModal);
  $('#btn-home-plan').addEventListener('click', openPlanModal);
  $('#btn-home-course').addEventListener('click', () => openCourseScreen());
  $('#course-home').addEventListener('click', () => showScreen('home'));
  $('#btn-course-back').addEventListener('click', () => { save.flush(); openCourseScreen(state.deck && state.deck.course && state.deck.course.id); });
  $('#course-send').addEventListener('click', courseSend);
  $('#course-export').addEventListener('click', openCourseExport);
  $('#course-cai').addEventListener('click', openClaudeAiInstructions);
  $('#btn-outline-cai').addEventListener('click', openClaudeAiInstructions);
  $('#course-paste-plan').addEventListener('click', () => openPasteModal({ kind: 'plan' }));
  $('#paste-go').addEventListener('click', runPaste);
  $('#paste-cancel').addEventListener('click', () => $('#paste-modal').close());
  $('#cai-close').addEventListener('click', () => $('#cai-modal').close());
  $('#cai-copy').addEventListener('click', () => copyText($('#cai-text').value, $('#cai-title').textContent));
  $('#cai-download').addEventListener('click', () => downloadBlob('LectureFlow instructions for Claude.txt', new Blob([$('#cai-text').value], { type: 'text/plain' })));
  $('#cx-go').addEventListener('click', runCourseExport);
  $('#cx-cancel').addEventListener('click', () => $('#cexport-modal').close());
  $('#cx-attach').addEventListener('click', () => $('#file-cx-book').click());
  $('#file-cx-book').addEventListener('change', e => { courseAttachBookPdf(e.target.files[0]); e.target.value = ''; });
  $('#course-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); courseSend(); } });
  $('#course-select').addEventListener('change', e => {
    if (e.target.value === '__new'){ courseCur = newCourse(); putCourse(courseCur); renderCourse(); $('#course-title').focus(); return; }
    courseCur = getCourse(e.target.value) || courseCur;
    renderCourse();
  });
  for (const [sel, key] of [['#course-title', 'title'], ['#course-meetings', 'meetings'], ['#course-objectives', 'objectives']])
    $(sel).addEventListener('change', e => { courseCur[key] = e.target.value.trim(); putCourse(courseCur); renderCourseSelect(); });
  $('#course-book').addEventListener('change', async e => {
    if (e.target.value === '__add'){
      e.target.value = courseCur.book || '';
      await openFigLib();
      $('#figlib-modal').addEventListener('close', async () => { bookMeta = null; await loadBooks(); renderCourseBooks(); }, { once: true });
      return;
    }
    courseCur.book = e.target.value;
    putCourse(courseCur);
    renderCourseChat();
  });
  $('#course-delete').addEventListener('click', () => {
    if (!confirm(`Delete the course plan “${courseCur.title || 'Untitled course'}”? Lecture decks you built stay in your deck list.`)) return;
    saveCourses(loadCourses().filter(c => c.id !== courseCur.id));
    courseCur = null;
    openCourseScreen();
  });
  $('#plan-cancel').addEventListener('click', () => $('#plan-modal').close());
  $('#plan-go').addEventListener('click', planLecture);
  $('#planprev-build').addEventListener('click', planBuildFromPreview);
  $('#planprev-text').addEventListener('click', planPreviewAsText);
  $('#planprev-cancel').addEventListener('click', () => { $('#planprev-modal').close(); planCtx = null; });
  $('#plan-book').addEventListener('change', onPlanBookChange);
  $('#plan-chapter').addEventListener('change', onPlanChapterChange);
  $('#plan-from').addEventListener('input', updatePlanGroundNote);
  $('#plan-to').addEventListener('input', updatePlanGroundNote);
  $('#file-plan-pdf').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; planUploadPdf(f); });
  $('#check-verify').addEventListener('click', runVerify);
  $('#btn-continue-slide').addEventListener('click', continueSlide);
  $('#btn-save-aboutme').addEventListener('click', saveAboutMe);
  $('#bg-plain-labels').addEventListener('change', () => {
    if (!guardDeck()) return;
    checkpoint();
    state.deck.labelStyle = $('#bg-plain-labels').checked ? 'plain' : null;
    refreshAll();
  });
  $('#bg-open-bottom').addEventListener('change', () => {
    if (!guardDeck()) return;
    checkpoint();
    state.deck.bottomStyle = $('#bg-open-bottom').checked ? 'open' : null;
    refreshAll();
  });
  $('#sel-truncate').addEventListener('click', () => {
    if ($('#sel-truncate').disabled) return;
    truncateMode = !truncateMode;
    renderEditor();
    if (truncateMode) toast('Truncate: click a word to cut the tail there; drag across words to cut a middle piece; click a struck word to restore. Esc when done.', 5200);
  });
  $('#sel-split').addEventListener('click', () => {
    if ($('#sel-split').disabled) return;
    const s = cur(); const info = selInfo(s, state.sel);
    if (info && info.type === 'ann') splitAnnTail(s, info.obj);
  });
  $('#sel-alt').addEventListener('click', openAltModal);
  $('#alt-gen').addEventListener('click', altGenerate);
  $('#alt-save').addEventListener('click', altSave);
  $('#alt-decorative').addEventListener('change', () => { $('#alt-text').disabled = $('#alt-decorative').checked; });
  $('#sel-cutout').addEventListener('click', async (e) => {
    const s = cur();
    if (!s || !state.sel || !state.sel.startsWith('img:')) return;
    const im = s.images.find(x => ('img:' + x.id) === state.sel);
    if (!im) return;
    checkpoint();
    await applyCutout(im, { hd: e.altKey });
    refreshAll();
  });
  const addTextBtn = $('#btn-add-text');
  if (addTextBtn) addTextBtn.addEventListener('click', addTextBox);
  const addOverlayBtn = $('#btn-add-overlay');
  if (addOverlayBtn) addOverlayBtn.addEventListener('click', addOverlay);
  const addArrowBtn = $('#btn-add-arrow');
  if (addArrowBtn) addArrowBtn.addEventListener('click', addArrow);
  $('#btn-add-recaps').addEventListener('click', addRoadmapRecaps);
  $('#ask-go').addEventListener('click', askClaude);
  $('#ask-input').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); askClaude(); }
    else if (e.key === 'Escape'){ e.preventDefault(); e.target.blur(); }
  });
  $('#ask-undo').addEventListener('click', () => { undo(); askStatus('Undone'); });
  $('#ask-close').addEventListener('click', () => askStatus(''));
  $('#btn-fill-figures').addEventListener('click', openFillFigures);
  $('#btn-fix-missing').addEventListener('click', openFixMissing);
  $('#fill-keep').addEventListener('click', fillKeep);
  $('#fill-close').addEventListener('click', closeFill);
  $('#fill-skip').addEventListener('click', fillSkip);
  $('#fill-back').addEventListener('click', fillBack);
  $('#fill-auto').addEventListener('click', fillAuto);
  // backups & storage
  $('#backup-chip').addEventListener('click', () => (backupDir && !backupReady()) ? backupResume() : openBackupModal());
  $('#btn-backup-resume').addEventListener('click', backupResume);
  $('#backup-resume2').addEventListener('click', backupResume);
  $('#backup-close').addEventListener('click', () => $('#backup-modal').close());
  $('#backup-choose').addEventListener('click', async () => {
    if (!(await backupChooseFolder())) return;
    backupModalStatus('Copying every deck into the backup folder…');
    const n = await backupEverything(m => backupModalStatus(m));
    backupModalStatus(`Done: ${n} deck${n === 1 ? '' : 's'} backed up. From now on every save is copied automatically.`);
    renderBackupModal();
  });
  $('#backup-now').addEventListener('click', async () => {
    const n = await backupEverything(m => backupModalStatus(m));
    backupModalStatus(`Done: ${n} deck${n === 1 ? '' : 's'} backed up.`);
    renderBackupModal();
  });
  $('#backup-download').addEventListener('click', async () => {
    backupModalStatus('Packing every deck into a .zip…');
    try {
      const n = await downloadFullBackup();
      backupModalStatus(`Downloaded a backup of ${n} deck${n === 1 ? '' : 's'}.`);
    } catch (e){ backupModalStatus('Could not build the backup (' + (e.message || 'error') + ')', true); }
    renderBackupModal();
  });
  $('#backup-restore').addEventListener('click', () => $('#file-restore').click());
  $('#file-restore').addEventListener('change', async e => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    backupModalStatus('Restoring…');
    try {
      const r = await restoreFromFiles(files);
      if (!r.found) backupModalStatus('No decks found in what you picked. Choose a LectureFlow backup .zip, or the .json files in your backup folder.', true);
      else backupModalStatus(`Restored: ${r.added} new, ${r.updated} updated from a newer backup, ${r.kept} already up to date here (local copies are never replaced by older ones).`);
      renderHome();
    } catch (e2){ backupModalStatus('Could not read that backup (' + (e2.message || 'error') + ')', true); }
  });

  // textbook figure library
  $('#fill-lib').addEventListener('click', openFigLib);
  $('#btn-figlib').addEventListener('click', openFigLib);
  $('#figlib-add').addEventListener('click', () => $('#file-figlib').click());
  $('#file-figlib').addEventListener('change', e => {
    const f = e.target.files[0];
    e.target.value = '';
    figLibAddFile(f);
  });
  $('#figlib-stop').addEventListener('click', () => { figLibCancel = true; });
  $('#figlib-close').addEventListener('click', () => $('#figlib-modal').close());
  $('#fill-go').addEventListener('click', () => fillSearch());
  $('#fill-query').addEventListener('keydown', e => { if (e.key === 'Enter') fillSearch(); });
  $('#sel-scope').addEventListener('change', () => {
    const s = cur();
    const info = s && selInfo(s, state.sel);
    if (!info || info.type !== 'overlay') return;
    checkpoint();
    info.obj.scope = $('#sel-scope').value;
    refreshAll();
  });

  // undo / redo
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-redo').addEventListener('click', redo);

  // slide management
  $('#btn-add-slide').addEventListener('click', () => {
    if (!state.deck) return;
    checkpoint();
    const s = blankSlide('content');
    s.headline = 'New slide';
    state.deck.slides.splice(state.cur + 1, 0, s);
    state.cur++;
    renderRail();
    selectSlide(state.cur);
    save();
  });
  $('#btn-dup-slide').addEventListener('click', () => {
    const s = cur(); if (!s) return;
    checkpoint();
    const copy = JSON.parse(JSON.stringify(s));
    copy.id = uid();
    const imgMap = {};
    copy.images.forEach(im => { const n = uid(); imgMap[im.id] = n; im.id = n; });
    copy.annotations.forEach(a => { a.id = uid(); if (a.img && imgMap[a.img]) a.img = imgMap[a.img]; });   // keep scene labels linked
    (copy.texts || []).forEach(t => t.id = uid());
    state.deck.slides.splice(state.cur + 1, 0, copy);
    state.cur++;
    renderRail();
    selectSlide(state.cur);
    save();
  });
  $('#btn-del-slide').addEventListener('click', () => {
    if (!state.deck || state.deck.slides.length <= 1){ toast('A deck needs at least one slide'); return; }
    checkpoint();
    state.deck.slides.splice(state.cur, 1);
    state.cur = clamp(state.cur, 0, state.deck.slides.length - 1);
    renderRail();
    selectSlide(state.cur);
    save();
  });

  // speaker notes
  $('#speaker-notes').addEventListener('focus', () => { if (cur()) checkpoint(); });
  $('#speaker-notes').addEventListener('input', e => {
    const s = cur();
    if (s){ s.notes = e.target.value; save(); }
  });

  // image panel
  $('#ip-go').addEventListener('click', () => runImageSearch());
  $('#ip-query').addEventListener('keydown', e => { if (e.key === 'Enter') runImageSearch(); });
  $('#ip-transparent').addEventListener('change', () => {
    if ($('#ip-query').value.trim()) runImageSearch();
  });
  // white image border: default on, and remember the choice between inserts
  $('#ip-border').checked = settings.imgBorder !== false;
  $('#ip-border').addEventListener('change', () => {
    settings.imgBorder = $('#ip-border').checked;
    localStorage.setItem(LS.settings, JSON.stringify(settings));
  });
  $$('.ip-tab').forEach(t => t.addEventListener('click', () => showPanelTab(t.dataset.tab)));

  // "your images" — drag-and-drop or browse from computer, kept for this session only
  const dz = $('#ip-upload-zone');
  $('#ip-upload-btn').addEventListener('click', () => $('#ip-upload').click());
  $('#ip-upload').addEventListener('change', e => {
    addLocalFiles(e.target.files);
    e.target.value = '';
  });
  const clearBtn = $('#ip-local-clear');
  if (clearBtn) clearBtn.addEventListener('click', clearLocalImages);
  dz.addEventListener('dragover', e => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dz.classList.add('drag-over');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
  dz.addEventListener('drop', e => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dz.classList.remove('drag-over');
    addLocalFiles(e.dataTransfer.files);
  });

  // PDF readings panel — upload a PDF, extract or crop figures from its pages
  const pdfDz = $('#pdf-upload-zone');
  $('#pdf-upload-btn').addEventListener('click', () => $('#pdf-upload').click());
  $('#pdf-upload').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) loadPdfFile(f);
    e.target.value = '';
  });
  pdfDz.addEventListener('dragover', e => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    pdfDz.classList.add('drag-over');
  });
  pdfDz.addEventListener('dragleave', () => pdfDz.classList.remove('drag-over'));
  pdfDz.addEventListener('drop', e => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    pdfDz.classList.remove('drag-over');
    const f = [...e.dataTransfer.files].find(f => f.type === 'application/pdf');
    if (f) loadPdfFile(f);
    else pdfStatus('That file is not a PDF', true);
  });
  $('#pdf-remove').addEventListener('click', clearPdf);
  $('#pdf-prev').addEventListener('click', () => gotoPdfPage(-1));
  $('#pdf-next').addEventListener('click', () => gotoPdfPage(1));
  $('#pdf-extract-page').addEventListener('click', () => autoExtractFigures(false));
  $('#pdf-extract-all').addEventListener('click', () => autoExtractFigures(true));
  $('#pdf-crop-mode').addEventListener('click', async () => {
    const on = !!(pdfState && !pdfState.cropMode);
    setCropMode(on);
    if (on){
      await renderPdfPage();
      // render a high-res canvas (scale 3) in the background for crop quality
      const page = pdfState.page;
      const vp = page.getViewport({ scale: 3 });
      const hrc = document.createElement('canvas');
      hrc.width = Math.round(vp.width); hrc.height = Math.round(vp.height);
      await page.render({ canvasContext: hrc.getContext('2d'), viewport: vp }).promise;
      if (pdfState) pdfState.highResCanvas = hrc;
    }
  });
  $('#pdf-page-wrap').addEventListener('pointerdown', pdfCropPointerDown);

  const autoBox = $('#ip-auto');
  if (autoBox){
    autoBox.checked = autoImages;
    autoBox.addEventListener('change', () => {
      autoImages = autoBox.checked;
      settings.autoImages = autoImages;
      localStorage.setItem(LS.settings, JSON.stringify(settings));
      if (autoImages){ lastAutoQuery = null; autoSearchSoon(); }
    });
  }

  // background panel
  $('#bg-go').addEventListener('click', () => runBgSearch());
  $('#bg-query').addEventListener('keydown', e => { if (e.key === 'Enter') runBgSearch(); });
  $('#bg-remove').addEventListener('click', () => {
    if (!guardDeck()) return;
    checkpoint();
    state.deck.background = null;
    showBgCurrent();
    refreshAll();
  });
  let blurCheckpointed = false;
  $('#bg-blur').addEventListener('pointerdown', () => { blurCheckpointed = false; });
  $('#bg-blur').addEventListener('input', () => {
    $('#bg-blur-val').textContent = $('#bg-blur').value + 'px';
    if (state.deck && state.deck.background){
      if (!blurCheckpointed){ checkpoint(); blurCheckpointed = true; }
      state.deck.background.blur = +$('#bg-blur').value;
      renderEditor();
      renderRail();
    }
  });
  $('#bg-blur').addEventListener('change', () => {
    if (state.deck && state.deck.background) save();
  });
  $('#bg-text').addEventListener('change', () => {
    if (!guardDeck()) return;
    checkpoint();
    setPhotoText(state.deck, $('#bg-text').value);
    syncPhotoText(); refreshAll();
  });
  let fadeCheckpointed = false;
  $('#bg-fade').addEventListener('pointerdown', () => { fadeCheckpointed = false; });
  $('#bg-fade').addEventListener('input', () => {
    if (!state.deck) return;
    if (!fadeCheckpointed){ checkpoint(); fadeCheckpointed = true; }
    state.deck.photoFade = +$('#bg-fade').value / 100;
    syncPhotoText(); renderEditor(); renderRail();
  });
  $('#bg-fade').addEventListener('change', () => { fadeCheckpointed = false; if (state.deck) save(); });
  $('#bg-fade-auto').addEventListener('click', () => {
    if (!guardDeck()) return;
    checkpoint();
    state.deck.photoFade = null;
    syncPhotoText(); refreshAll();
  });
  $('#sel-backing').addEventListener('click', () => {
    const s = cur(), im = s && state.sel && s.images.find(x => ('img:' + x.id) === state.sel);
    if (!im) return;
    if (!im.cutout){ toast('A backing is for see-through graphics; this picture already has its own background'); return; }
    checkpoint();
    im.backing = !imageBacking(im, isDark(s), !!(state.deck.background && state.deck.background.src && !s.noBg && !(state.deck.bgFirstOnly && state.cur > 0)));
    refreshAll();
  });
  $('#bg-frame').addEventListener('change', () => {
    if (!guardDeck()) return;
    checkpoint();
    state.deck.frame = $('#bg-frame').checked;
    refreshAll();
  });
  $('#bg-first-only').addEventListener('change', () => {
    if (!guardDeck()) return;
    checkpoint();
    state.deck.bgFirstOnly = $('#bg-first-only').checked;
    refreshAll();
  });
  $('#bg-sharp-first').addEventListener('change', () => {
    if (!guardDeck()) return;
    checkpoint();
    state.deck.bgSharpFirst = $('#bg-sharp-first').checked;
    refreshAll();
  });
  $('#bg-motion').addEventListener('change', () => {
    if (!guardDeck()) return;
    checkpoint();
    state.deck.motion = $('#bg-motion').checked;
    save();
  });
  $('#bg-arrows').addEventListener('change', () => {
    if (!guardDeck()) return;
    checkpoint();
    state.deck.arrows = $('#bg-arrows').value;
    refreshAll();
  });
  let textScaleCheckpointed = false;
  $('#bg-textscale').addEventListener('pointerdown', () => { textScaleCheckpointed = false; });
  $('#bg-textscale').addEventListener('input', () => {
    if (!guardDeck()) return;
    if (!textScaleCheckpointed){ checkpoint(); textScaleCheckpointed = true; }
    state.deck.textScale = +$('#bg-textscale').value;
    $('#bg-textscale-val').textContent = Math.round(state.deck.textScale * 100) + '%';
    renderEditor();
    renderRail();
  });
  $('#bg-textscale').addEventListener('change', () => {
    if (!guardDeck()) return;
    save();
  });

  // drop images onto the canvas
  const wrap = $('#canvas-wrap');

  // trackpad pinch or ctrl+scroll → zoom the slide canvas
  wrap.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const factor = Math.pow(0.998, e.deltaY);
    userZoom = Math.max(0.4, Math.min(3, userZoom * factor));
    fitCanvas();
  }, { passive: false });

  wrap.addEventListener('dragover', e => {
    if (e.dataTransfer.types.includes('text/lf-image')) e.preventDefault();
  });
  wrap.addEventListener('drop', e => {
    const data = e.dataTransfer.getData('text/lf-image');
    if (!data) return;
    e.preventDefault();
    let r;
    try { r = JSON.parse(data); } catch (err) { return; }
    const rect = $('#canvas-scale').getBoundingClientRect();
    const at = {
      x: clamp((e.clientX - rect.left) / viewScale, 0, SLIDE_W),
      y: clamp((e.clientY - rect.top) / viewScale, 0, SLIDE_H),
    };
    insertImageFromResult(r, at);
  });

  // paste an image from the clipboard (e.g. a screenshot or a copied web
  // image) straight onto the current slide. If the clipboard holds no
  // image, fall through to the browser's normal text-paste behavior.
  document.addEventListener('paste', e => {
    if (!state.deck || $('#screen-editor').hidden || presenting) return;
    if (document.querySelector('dialog[open]')) return;
    const items = [...(e.clipboardData ? e.clipboardData.items : [])];
    const item = items.find(it => it.type && it.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    const file = item.getAsFile();
    if (!file) return;
    blobToDataURL(file).then(async src => {
      try { src = await shrinkImage(src); } catch (e) {}
      insertImageFromResult({
        provider: 'local', title: 'Pasted image', author: '', authorUrl: '',
        license: '', licenseUrl: '', pageUrl: '', sourceName: 'Pasted image',
        full: src, thumb: src,
      });
    });
  });

  // keyboard
  document.addEventListener('keydown', e => {
    if (presenting){
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown'){
        e.preventDefault();
        if (presentReveal < presentSteps.length){ presentReveal++; applyPresentReveal(); }  // reveal next build step
        else if (presentIdx < state.deck.slides.length - 1){ presentIdx++; presentReveal = 0; renderPresent(1); }  // then advance the slide
      }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp'){
        e.preventDefault();
        if (presentReveal > 0){ presentReveal--; applyPresentReveal(); }                     // step the build back
        else if (presentIdx > 0){ presentIdx--; presentReveal = 1e9; renderPresent(-1); }     // prior slide shown fully built
      }
      else if (e.key.toLowerCase() === 's'){ e.preventDefault(); presentNotesOn = !presentNotesOn; renderPresent(); }
      else if (e.key === 'Escape'){ stopPresent(); }
      return;
    }
    const t = e.target;
    const editing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === 'z' || e.key === 'Z') && !editing && state.deck && !$('#screen-editor').hidden){
      e.preventDefault(); e.shiftKey ? redo() : undo(); return;
    }
    if (mod && (e.key === 'y' || e.key === 'Y') && !editing && state.deck && !$('#screen-editor').hidden){
      e.preventDefault(); redo(); return;
    }
    // Ctrl/Cmd+K (or / outside a text box) jumps to Ask Claude
    if (state.deck && !$('#screen-editor').hidden && ((mod && (e.key === 'k' || e.key === 'K')) || (!editing && e.key === '/'))){
      e.preventDefault(); $('#ask-input').focus(); return;
    }
    if (editing) return;
    if (!state.deck || $('#screen-editor').hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'PageDown'){ e.preventDefault(); selectSlide(state.cur + 1); }
    else if (e.key === 'ArrowUp' || e.key === 'PageUp'){ e.preventDefault(); selectSlide(state.cur - 1); }
    else if (e.key === 'Delete' || e.key === 'Backspace'){ if (state.sel || state.selMulti.length >= 2){ e.preventDefault(); checkpoint(); deleteSelected(); } }
    else if (e.key === 'Escape'){ if (state.sel || state.selMulti.length || truncateMode){ e.preventDefault(); setSel(null); } }
  });
  $('#present-overlay').addEventListener('click', e => {
    if (e.target.closest('#present-notes') || e.target.closest('#present-exit')) return;
    if (presentReveal < presentSteps.length){ presentReveal++; applyPresentReveal(); return; }
    if (presentIdx >= state.deck.slides.length - 1){ stopPresent(); return; }
    presentIdx++; presentReveal = 0; renderPresent(1);
  });
  $('#present-exit').addEventListener('click', e => { e.stopPropagation(); stopPresent(); });
  // some browsers (e.g. Chrome) exit fullscreen on Esc without delivering that
  // keydown to the page — without this, the overlay would be stranded on top
  // of a no-longer-fullscreen window with no way back
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && presenting) stopPresent();
  });

  window.addEventListener('resize', () => {
    fitCanvas();
    if (state.deck && !$('#screen-editor').hidden) renderEditor();
    if (presenting) renderPresent();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveDeckNow(); });
  // belt-and-suspenders: pagehide fires when navigating away or closing the tab
  window.addEventListener('pagehide', () => saveDeckNow());
}

/* ================= Google Drive sync ================= */

let _driveToken = null, _driveTokenExpiry = 0, _driveTokenClient = null, _driveFolderId = null;

// Silent auto-save to Drive (fires 60s after last edit, only if already authenticated)
const _driveAutoSave = debounce(async () => {
  if (!state.deck || !settings.driveClientId || !_driveToken || Date.now() >= _driveTokenExpiry) return;
  try {
    const folderId = await driveEnsureFolder();
    if (!folderId) return;
    const d = state.deck;
    const fileName = safeName(d.title || 'Untitled') + '.lectureflow.json';
    const content = JSON.stringify(d);
    const result = await driveUpload(
      d.driveFileId || null,
      d.driveFileId ? { name: fileName } : { name: fileName, parents: [folderId] },
      content);
    if (result && !d.driveFileId){
      d.driveFileId = result.id;
      // persist the new driveFileId without re-triggering auto-save
      await putDeck(d);
    }
  } catch(e) { /* silent — user isn't expecting this */ }
}, 60000);

async function driveAuth(){
  if (!settings.driveClientId){
    toast('Add a Google OAuth Client ID in Settings → Google Drive sync to enable this feature');
    return null;
  }
  if (_driveToken && Date.now() < _driveTokenExpiry) return _driveToken;
  if (!window.google?.accounts?.oauth2){
    try { await loadScript('https://accounts.google.com/gsi/client'); }
    catch(e){ toast('Could not load Google Sign-In library — check your network'); return null; }
  }
  return new Promise(resolve => {
    if (!_driveTokenClient || _driveTokenClient._cid !== settings.driveClientId){
      _driveTokenClient = google.accounts.oauth2.initTokenClient({
        client_id: settings.driveClientId,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: resp => {
          if (resp.error){ resolve(null); return; }
          _driveToken = resp.access_token;
          _driveTokenExpiry = Date.now() + (resp.expires_in || 3600) * 1000 - 60000;
          _driveFolderId = null;
          resolve(_driveToken);
        },
        error_callback: () => resolve(null),
      });
      _driveTokenClient._cid = settings.driveClientId;
    }
    _driveTokenClient.requestAccessToken();
  });
}

async function driveUpload(fileId, meta, content){
  const token = await driveAuth();
  if (!token) return null;
  const url = fileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=resumable&fields=id`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id';
  const initRes = await fetch(url, {
    method: fileId ? 'PATCH' : 'POST',
    headers: { 'Authorization': 'Bearer ' + token,
                'Content-Type': 'application/json; charset=UTF-8',
                'X-Upload-Content-Type': 'application/json' },
    body: JSON.stringify(meta),
  });
  if (!initRes.ok){ if (initRes.status === 401) _driveToken = null; throw new Error('Drive API ' + initRes.status); }
  const uploadUrl = initRes.headers.get('Location');
  const uploadRes = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: content });
  if (!uploadRes.ok) throw new Error('Drive upload ' + uploadRes.status);
  return uploadRes.json();
}

async function driveEnsureFolder(){
  if (_driveFolderId) return _driveFolderId;
  const token = await driveAuth();
  if (!token) return null;
  const q = encodeURIComponent("name='LectureFlow' and mimeType='application/vnd.google-apps.folder' and trashed=false");
  const r = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`,
    { headers: { 'Authorization': 'Bearer ' + token } });
  const d = await r.json();
  if (d.files?.length){ _driveFolderId = d.files[0].id; return _driveFolderId; }
  const cr = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'LectureFlow', mimeType: 'application/vnd.google-apps.folder' }),
  });
  const folder = await cr.json();
  _driveFolderId = folder.id;
  return _driveFolderId;
}

async function driveSaveDeck(d){
  d = d || state.deck;
  if (!d){ toast('Open a deck first, then use Export → Save to Drive'); return; }
  if (!settings.driveClientId){ toast('Add a Google OAuth Client ID in Settings → Google Drive sync'); return; }
  toast('Saving to Google Drive…', 12000);
  try {
    const folderId = await driveEnsureFolder();
    if (!folderId) return;
    const fileName = safeName(d.title || 'Untitled') + '.lectureflow.json';
    const content = JSON.stringify(d);
    const result = await driveUpload(
      d.driveFileId || null,
      d.driveFileId ? { name: fileName } : { name: fileName, parents: [folderId] },
      content);
    if (!result) return;
    if (!d.driveFileId){
      d.driveFileId = result.id;
      await putDeck(d); // persist driveFileId without re-triggering auto-save
    }
    toast('Saved to Google Drive ✓');
  } catch(e){
    console.error('Drive save:', e);
    toast('Drive save failed — ' + (e.message || 'unknown error'));
  }
}

async function driveListFiles(){
  const folderId = await driveEnsureFolder();
  if (!folderId) return [];
  const token = await driveAuth();
  if (!token) return [];
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const r = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime+desc`,
    { headers: { 'Authorization': 'Bearer ' + token } });
  if (!r.ok) return [];
  return (await r.json()).files || [];
}

async function driveDeleteFile(fileId){
  const token = await driveAuth();
  if (!token) return;
  await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}`,
    { method: 'DELETE', headers: { 'Authorization': 'Bearer ' + token } });
}

async function driveOpenDeck(fileId){
  try {
    const token = await driveAuth();
    if (!token) return;
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
      { headers: { 'Authorization': 'Bearer ' + token } });
    if (!r.ok) throw new Error('download ' + r.status);
    const d = migrateDeck(await r.json());
    if (!d || !Array.isArray(d.slides)) throw new Error('invalid deck');
    d.id = d.id || uid();
    d.driveFileId = fileId;
    openDeck(d);
    $('#drive-modal')?.close();
    toast(`Opened "${d.title || 'Untitled'}" from Drive`);
  } catch(e){
    console.error('Drive open:', e);
    toast('Could not open deck from Drive — ' + e.message);
  }
}

function renderTasteModal(){
  const starred = deckIndex().filter(e => e.starred);
  const rec = loadTaste();
  const meta = $('#taste-meta');
  const body = $('#taste-profile');
  meta.textContent = `${starred.length} deck${starred.length === 1 ? '' : 's'} starred`
    + (rec ? ` · profile last built ${new Date(rec.at).toLocaleDateString()} from ${rec.count} deck${rec.count === 1 ? '' : 's'}` : ' · no profile yet');
  if (rec && rec.profile){
    body.textContent = rec.profile;
  } else if (starred.length < 2){
    body.textContent = 'Star at least 2 finished decks (the ★ on each deck card), then click "Analyze / refresh" to learn your taste. The more you star, the sharper it gets.';
  } else {
    body.textContent = 'Click "Analyze / refresh" to build your taste profile from the decks you\'ve starred.';
  }
}

function openTasteModal(){
  renderTasteModal();
  $('#taste-status').hidden = true;
  $('#taste-modal').showModal();
}

async function refreshTaste(){
  if (!settings.anthropicKey){
    toast('Add your Anthropic API key in Settings to analyze your taste');
    return;
  }
  const st = $('#taste-status');
  st.hidden = false; st.classList.remove('err'); st.textContent = 'Analyzing your starred decks…';
  $('#taste-refresh').disabled = true;
  try {
    const rec = await analyzeTaste();
    if (rec){ renderTasteModal(); st.hidden = true; }
    else { st.textContent = 'Star at least 2 finished decks first.'; }
  } catch (e){
    st.classList.add('err'); st.textContent = "Couldn't analyze: " + e.message;
  } finally {
    $('#taste-refresh').disabled = false;
  }
}

async function openDriveModal(){
  if (!settings.driveClientId){
    toast('Add a Google OAuth Client ID in Settings → Google Drive sync first');
    $('#btn-settings').click();
    return;
  }
  const dlg = $('#drive-modal');
  const list = $('#drive-list');
  list.innerHTML = '';
  const loading = el('p', 'muted'); loading.style.padding = '16px 0';
  loading.textContent = 'Connecting to Google Drive…';
  list.appendChild(loading);
  dlg.showModal();
  try {
    const files = await driveListFiles();
    list.innerHTML = '';
    if (!files.length){
      const msg = el('p', 'muted'); msg.style.padding = '16px 0';
      msg.textContent = 'No LectureFlow decks in Drive yet. Open a deck in the editor and use Export → Save to Drive to back it up.';
      list.appendChild(msg);
      return;
    }
    files.forEach(f => {
      const li = el('li', 'drive-item');
      const info = el('div', 'drive-item-info');
      const name = el('div', 'drive-item-name');
      name.textContent = f.name.replace(/\.lectureflow\.json$/i, '');
      const meta = el('div', 'drive-item-meta');
      const sz = f.size ? ' · ' + (f.size / 1048576).toFixed(1) + ' MB' : '';
      meta.textContent = new Date(f.modifiedTime).toLocaleDateString() + sz;
      info.append(name, meta);
      const btns = el('div', 'drive-item-btns');
      const openBtn = el('button', 'btn small ghost'); openBtn.textContent = 'Open';
      openBtn.onclick = () => driveOpenDeck(f.id);
      const delBtn = el('button', 'btn small ghost'); delBtn.textContent = '✕';
      delBtn.title = 'Delete from Drive (your local copy is unaffected)';
      delBtn.style.color = '#f87171';
      delBtn.onclick = async () => {
        if (!confirm(`Delete "${name.textContent}" from Google Drive?\n\nThis only removes the Drive backup — your local copy in this browser is unaffected.`)) return;
        await driveDeleteFile(f.id);
        li.remove();
        if (!$('#drive-list li')){ const msg = el('p','muted'); msg.style.padding='16px 0'; msg.textContent='No decks in Drive.'; list.appendChild(msg); }
        toast('Deleted from Drive');
      };
      btns.append(openBtn, delBtn);
      li.append(info, btns);
      list.appendChild(li);
    });
  } catch(e){
    list.innerHTML = '';
    const err = el('p'); err.style.cssText = 'color:#f87171;padding:16px 0';
    err.textContent = 'Could not load Drive files — ' + (e.message || 'check your Client ID and try again');
    list.appendChild(err);
  }
}

/* ================= IDB migration ================= */

async function idbMigrate(){
  const idx = deckIndex();
  for (const entry of idx){
    const key = LS.deck(entry.id);
    const raw = localStorage.getItem(key);
    if (raw){
      try { await IDB.set(key, raw); localStorage.removeItem(key); } catch(e) {}
    }
  }
}

/* ================= init ================= */

async function init(){
  // shared slide styles, injected once (also embedded into exports)
  const st = document.createElement('style');
  st.textContent = slideCSS(true);
  document.head.appendChild(st);

  wireUI();
  if (BUNDLE_WORKER) return;                 // a hidden copy that only builds a bundle (see runBundleJob)

  // migrate any decks still in localStorage → IndexedDB (one-time, safe to re-run)
  await idbMigrate();
  // bring back any deck that's in storage but missing from the home screen
  try {
    const found = await recoverOrphanDecks();
    if (found) setTimeout(() => toast(`Recovered ${found} deck${found === 1 ? '' : 's'} that had dropped off your home screen. ${found === 1 ? 'It’s' : 'They’re'} in All decks.`, 12000), 800);
  } catch (e){}
  ensurePersistentStorage().then(updateBackupUI);
  backupInit();
  // write any pending backup before the tab is hidden or closed
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') backupFlush(); });

  const curId = localStorage.getItem(LS.current);
  const d = curId && await loadDeck(curId);
  if (d && d.slides && d.slides.length){
    openDeck(d);
  } else if (deckIndex().length){
    showScreen('home');
  } else {
    showScreen('outline');
  }
  resumeBundles().catch(e => console.warn('bundles', e));
}

window.bundleWorkerReady = init();

/* show which version is running (next to the LectureFlow name) */
(() => { const v = document.getElementById('brand-ver'); if (v) v.textContent = 'v' + APP_VERSION; })();
