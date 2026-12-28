/**
 * Pre-compiled static CSS for the Civic UK Charity theme.
 * GOV.UK-inspired WCAG 2.1 AAA-first clarity: stark white surface,
 * crisp sans-serif typography, high-visibility #FFDD00 / #0B0C0C focus rings,
 * structured service cards, 320px reflow, prefers-reduced-motion,
 * native CSP-safe <progress>, and full 8-block builder styles.
 */
export const CIVIC_THEME_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{font-size:100%;line-height:1.65;-webkit-text-size-adjust:100%}
body{margin:0;background:#F7F9FB;color:var(--ks-ink);font-family:"GDS Transport",system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:1.0625rem;min-height:100vh;display:flex;flex-direction:column;overflow-wrap:break-word}
h1,h2,h3,h4,h5,h6{font-family:inherit;font-weight:700;line-height:1.22;margin:0 0 .85rem;color:var(--ks-ink);letter-spacing:-0.015em}
h1{font-size:clamp(2.05rem,4vw,2.9rem)}
h2{font-size:clamp(1.45rem,2.6vw,1.95rem);margin-top:2.5rem;padding-bottom:.45rem;border-bottom:2px solid #D4DCE3}
h3{font-size:1.22rem;line-height:1.3}
h4{font-size:1.08rem}
p{margin:0 0 1.1rem;max-width:65ch}
a{color:var(--ks-primary);text-decoration:underline;text-underline-offset:3px;text-decoration-thickness:2px}
a:hover{text-decoration-thickness:3px}
a:focus-visible,button:focus-visible,summary:focus-visible,[tabindex]:focus-visible{background:var(--ks-focus);color:#0B0C0C;outline:3px solid var(--ks-focus);outline-offset:0;box-shadow:0 -2px var(--ks-focus),0 4px #0B0C0C;text-decoration:none;border-radius:3px}
img{max-width:100%;height:auto;display:block}
.ks-skip{position:absolute;left:-9999px;top:0;background:var(--ks-focus);color:#0B0C0C;padding:.85rem 1.25rem;font-weight:700;z-index:1000;text-decoration:underline}
.ks-skip:focus{left:0;right:0}
.ks-container{width:100%;max-width:72rem;margin:0 auto;padding:0 clamp(.9rem,3vw,1.5rem)}
.ks-preview-bar{background:#0B0C0C;color:#FFDD00;padding:.65rem 0;border-bottom:4px solid #FFDD00;font-size:.95rem}
.ks-preview-inner{display:flex;flex-wrap:wrap;gap:.75rem;align-items:center;justify-content:space-between}
.ks-preview-btn{background:#FFDD00;color:#0B0C0C;border:2px solid #0B0C0C;padding:.4rem .95rem;border-radius:6px;font-weight:700;cursor:pointer;font-size:.92rem}
.ks-header{background:#FFFFFF;border-top:6px solid var(--ks-primary);border-bottom:1.5px solid #D4DCE3;padding:1.05rem 0;box-shadow:0 2px 10px rgba(11,12,12,.04)}
.ks-header-inner{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem 1.5rem}
.ks-brand{display:flex;align-items:center;gap:.85rem;text-decoration:none;color:var(--ks-ink);font-weight:700;font-size:1.38rem;letter-spacing:-0.015em}
.ks-brand img{height:52px;width:auto;border-radius:4px}
.ks-nav{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem .5rem}
.ks-nav a{text-decoration:none;font-weight:700;font-size:1rem;padding:.55rem .7rem;min-height:44px;display:inline-flex;align-items:center;color:var(--ks-ink);border-radius:8px;border-bottom:3px solid transparent;transition:background-color .15s ease,color .15s ease}
.ks-nav a:hover{background:color-mix(in srgb,var(--ks-primary) 9%,#FFFFFF);color:var(--ks-primary)}
.ks-nav a[aria-current="page"]{color:var(--ks-primary);background:color-mix(in srgb,var(--ks-primary) 11%,#FFFFFF);border-bottom:3px solid var(--ks-primary)}
.ks-nav a.ks-btn{margin-left:.35rem;border-bottom:none}
.ks-btn{display:inline-flex;align-items:center;justify-content:center;gap:.45rem;background:var(--ks-primary);color:var(--ks-primary-ink);padding:.75rem 1.35rem;min-height:46px;border-radius:8px;text-decoration:none;font-weight:700;font-size:1.02rem;border:2px solid var(--ks-primary);box-shadow:0 2px 4px rgba(11,12,12,.12);transition:filter .15s ease,transform .15s ease}
.ks-btn:hover{filter:brightness(1.08);transform:translateY(-1px)}
.ks-btn-accent{background:var(--ks-accent);color:var(--ks-accent-ink);border-color:var(--ks-accent)}
.ks-btn-outline{background:#FFFFFF;color:var(--ks-primary);border:2px solid var(--ks-primary);box-shadow:none}
.ks-btn-outline:hover{background:color-mix(in srgb,var(--ks-primary) 9%,#FFFFFF);filter:none}
.ks-lang{display:flex;flex-wrap:wrap;gap:.5rem;font-size:.9rem;align-items:center}
.ks-lang a{padding:.3rem .6rem;border-radius:6px;border:2px solid var(--ks-ink);text-decoration:none;color:var(--ks-ink);font-weight:700}
.ks-lang a[aria-current="true"]{background:var(--ks-primary);color:var(--ks-primary-ink);border-color:var(--ks-primary)}
main{flex:1;padding:2.5rem 0 4rem}
.ks-hero,.ks-block-hero{background:linear-gradient(135deg,#FFFFFF 0%,color-mix(in srgb,var(--ks-primary) 8%,#FFFFFF) 100%);border:1.5px solid color-mix(in srgb,var(--ks-primary) 24%,#D4DCE3);border-left:8px solid var(--ks-primary);border-radius:14px;padding:clamp(1.5rem,4vw,2.75rem);margin-bottom:2.75rem;box-shadow:0 4px 18px rgba(11,12,12,.05)}
.ks-block-hero h2{margin-top:0;border-bottom:none;padding-bottom:0;font-size:clamp(1.55rem,3vw,2.15rem)}
.ks-hero-grid{display:grid;grid-template-columns:1fr;gap:1.75rem;align-items:center}
@media (min-width:768px){.ks-hero-grid{grid-template-columns:1.15fr .85fr;gap:2.25rem}}
.ks-hero-media img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px;box-shadow:0 8px 24px rgba(11,12,12,.12);border:1px solid rgba(11,12,12,.08)}
.ks-block-hero-media{margin-top:0;border:none}
.ks-hero-lead{font-size:1.2rem;line-height:1.6;color:#2E3538;margin-bottom:1.5rem}
.ks-hero-actions{display:flex;flex-wrap:wrap;gap:.85rem}
.ks-section-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:.5rem 1rem;margin-top:2.75rem;padding-bottom:.45rem;border-bottom:2px solid color-mix(in srgb,var(--ks-primary) 20%,#D4DCE3)}
.ks-section-head h2{margin:0;padding:0;border:none}
.ks-section-more{font-weight:700;font-size:1rem;white-space:nowrap}
.ks-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,19.5rem),1fr));gap:1.5rem;margin-top:1.35rem}
.ks-card{background:#FFFFFF;border:1.5px solid #D8DFE5;border-top:4px solid var(--ks-primary);border-radius:12px;padding:1.35rem;display:flex;flex-direction:column;gap:.6rem;box-shadow:0 2px 8px rgba(11,12,12,.05);transition:border-color .15s ease,box-shadow .15s ease;overflow:hidden}
.ks-card:hover{border-color:var(--ks-primary);box-shadow:0 6px 20px rgba(11,12,12,.09)}
.ks-card>img{margin:-1.35rem -1.35rem .65rem;width:calc(100% + 2.7rem);max-width:none;aspect-ratio:16/10;object-fit:cover;border-bottom:1px solid #E5EBF0}
.ks-card-team>img{aspect-ratio:4/3;object-position:center 20%}
.ks-card h2,.ks-card h3{margin:0 0 .25rem;padding:0;border:none;font-size:1.25rem}
.ks-card p{margin:0 0 .45rem}
.ks-card p:last-child{margin-bottom:0}
.ks-detail-hero-img{width:100%;max-height:460px;object-fit:cover;border-radius:12px;margin:1.25rem 0 1.75rem;box-shadow:0 6px 20px rgba(11,12,12,.1);border:1px solid #D8DFE5}
.ks-info-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1rem 1.5rem;margin:1.5rem 0 2rem;background:#FFFFFF}
.ks-info-grid dt{color:var(--ks-primary);font-size:.92rem;text-transform:uppercase;letter-spacing:.03em;margin-bottom:.2rem}
.ks-info-grid dd{margin:0;color:var(--ks-ink)}
.ks-meta{font-size:.94rem;color:var(--ks-ink-muted)}
.ks-badge{display:inline-block;font-size:.82rem;font-weight:700;text-transform:uppercase;letter-spacing:.04em;padding:.22rem .65rem;border-radius:999px;background:color-mix(in srgb,var(--ks-primary) 9%,#FFFFFF);color:var(--ks-primary);border:1px solid color-mix(in srgb,var(--ks-primary) 26%,#D8DFE5);width:fit-content}
.ks-badge-urgent{background:var(--ks-accent);color:var(--ks-accent-ink);border-color:var(--ks-accent)}
.ks-giftaid-badge{display:inline-block;font-size:.9rem;font-weight:700;padding:.3rem .75rem;border-radius:999px;background:#FFFFFF;color:var(--ks-accent);border:2px solid var(--ks-accent);width:fit-content;margin-bottom:.85rem}
.ks-prose{max-width:65ch;font-size:1.0625rem}
.ks-prose ul,.ks-prose ol{padding-left:1.5rem;margin:0 0 1.15rem}
.ks-prose li{margin-bottom:.45rem}
.ks-prose blockquote{border-left:5px solid var(--ks-accent);background:#FFFFFF;border-radius:0 10px 10px 0;margin:1.5rem 0;padding:1rem 1.25rem;color:var(--ks-ink);box-shadow:0 2px 6px rgba(11,12,12,.04)}
.ks-prose table{width:100%;border-collapse:collapse;margin:1.25rem 0;display:block;overflow-x:auto}
.ks-prose th,.ks-prose td{border:1px solid #D8DFE5;padding:.65rem .9rem;text-align:left;background:#FFFFFF}
progress.ks-progress{display:block;width:100%;height:14px;appearance:none;-webkit-appearance:none;background:#E6ECEF;border:1.5px solid #B6C5CA;border-radius:999px;overflow:hidden;margin:.5rem 0}
progress.ks-progress::-webkit-progress-bar{background:#E6ECEF;border-radius:999px}
progress.ks-progress::-webkit-progress-value{background:var(--ks-accent);border-radius:999px}
progress.ks-progress::-moz-progress-bar{background:var(--ks-accent);border-radius:999px}
.ks-block{margin:2.75rem 0}
.ks-block:first-child{margin-top:0}
.ks-block-cta{background:#FFFFFF;border:1.5px solid color-mix(in srgb,var(--ks-primary) 24%,#D8DFE5);border-left:8px solid var(--ks-primary);border-radius:12px;padding:clamp(1.35rem,3vw,2.15rem);box-shadow:0 3px 12px rgba(11,12,12,.05)}
.ks-block-cta h2{margin-top:0;border-bottom:none;padding-bottom:0}
.ks-cta-donate{border-left-color:var(--ks-accent);background:linear-gradient(135deg,#FFFFFF 0%,color-mix(in srgb,var(--ks-accent) 8%,#FFFFFF) 100%)}
.ks-cta-get_help{background:#FFFFFF;border-left-color:var(--ks-primary)}
.ks-stats-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:1.15rem;margin:1.35rem 0 0;padding:0}
.ks-stat-item{background:#FFFFFF;border:1.5px solid #D4DCE3;border-top:4px solid var(--ks-primary);border-radius:12px;padding:1.35rem;display:flex;flex-direction:column;gap:.3rem;box-shadow:0 2px 8px rgba(11,12,12,.04)}
.ks-stat-value{font-size:clamp(1.95rem,3.2vw,2.5rem);font-weight:700;color:var(--ks-primary);margin:0;order:-1;line-height:1.15}
.ks-stat-label{font-weight:700;color:var(--ks-ink);margin:0;font-size:1.05rem}
.ks-stat-context{font-size:.94rem;color:var(--ks-ink-muted);margin:0}
.ks-faq-list{display:flex;flex-direction:column;gap:.85rem;margin-top:1.35rem}
.ks-faq-item{background:#FFFFFF;border:1.5px solid #D4DCE3;border-left:5px solid var(--ks-primary);border-radius:10px;padding:1rem 1.25rem;box-shadow:0 1px 4px rgba(11,12,12,.04)}
.ks-faq-item summary{font-weight:700;font-size:1.1rem;cursor:pointer;color:var(--ks-primary);padding:.35rem 0;min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:1rem;line-height:1.4;list-style:none}
.ks-faq-item summary::-webkit-details-marker{display:none}
.ks-faq-item summary::after{content:"+";font-size:1.45rem;font-weight:700;line-height:1;color:var(--ks-primary);flex-shrink:0}
.ks-faq-item[open] summary{margin-bottom:.75rem;color:var(--ks-ink)}
.ks-faq-item[open] summary::after{content:"−";color:var(--ks-ink)}
.ks-breadcrumb{margin:0 0 1.25rem;font-size:.96rem}
.ks-breadcrumb ol{list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .55rem}
.ks-breadcrumb li+li::before{content:"/";margin-right:.55rem;color:var(--ks-ink-muted)}
.ks-breadcrumb li[aria-current="page"]{color:var(--ks-ink-muted);font-weight:600}
.ks-back-link{margin-top:2.25rem;padding-top:1.25rem;border-top:1.5px solid #D4DCE3;font-weight:700}
.ks-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.ks-btn:focus-visible,.ks-nav a:focus-visible{background:var(--ks-focus)!important;color:#0B0C0C!important;border-color:#0B0C0C!important;box-shadow:0 -2px var(--ks-focus),0 4px #0B0C0C!important}
main[tabindex="-1"]:focus:not(:focus-visible){outline:none}
.ks-doc-list{list-style:none;padding:0;margin:1.35rem 0 0;display:flex;flex-direction:column;gap:.9rem}
.ks-doc-item{background:#FFFFFF;border:1.5px solid #D4DCE3;border-radius:12px;padding:1.15rem 1.35rem;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.85rem 1.35rem;box-shadow:0 2px 6px rgba(11,12,12,.04)}
.ks-doc-meta{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin-top:.3rem}
.ks-contact-list{list-style:none;padding:0;margin:.85rem 0 0;display:flex;flex-direction:column;gap:.65rem;font-size:1.08rem}
.ks-footer{background:#FFFFFF;border-top:4px solid var(--ks-primary);padding:2.75rem 0;font-size:.98rem;color:var(--ks-ink-muted);margin-top:auto}
.ks-footer-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1.75rem;margin-bottom:1.75rem}
.ks-footer h2{font-size:1.1rem;margin:0 0 .7rem;padding:0;border:none;color:var(--ks-ink)}
.ks-footer ul{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:.35rem}
.ks-footer a{display:inline-block;padding:.3rem 0}
.ks-footer-note{margin-bottom:.85rem;color:var(--ks-ink);font-weight:700;font-size:1.02rem}
.ks-legal{border-top:1.5px solid #D4DCE3;padding-top:1.15rem;font-size:.92rem;color:var(--ks-ink)}
@media (forced-colors:active){.ks-btn,.ks-card,.ks-badge,.ks-faq-item,.ks-hero,.ks-block-hero{border:2px solid ButtonText}}
@media print{.ks-skip,.ks-nav,.ks-preview-bar,.ks-lang{display:none!important}body{background:#FFFFFF;color:#000000;font-size:12pt}.ks-card,.ks-hero,.ks-block-hero{box-shadow:none;border:1px solid #000000}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`.trim();
