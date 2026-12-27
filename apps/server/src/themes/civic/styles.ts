/**
 * Pre-compiled static CSS for the Civic UK Charity theme.
 * GOV.UK-inspired WCAG 2.1 AAA-first clarity: stark white surface,
 * crisp sans-serif typography, high-visibility #FFDD00 / #0B0C0C focus rings,
 * structured service cards, 320px reflow, prefers-reduced-motion,
 * native CSP-safe <progress>, and full 8-block builder styles.
 */
export const CIVIC_THEME_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{font-size:100%;line-height:1.6;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--ks-surface);color:var(--ks-ink);font-family:"GDS Transport",system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;min-height:100vh;display:flex;flex-direction:column;overflow-wrap:break-word}
h1,h2,h3,h4,h5,h6{font-family:inherit;font-weight:700;line-height:1.2;margin:0 0 .85rem;color:var(--ks-ink);letter-spacing:-0.01em}
h1{font-size:clamp(2rem,4.2vw,2.85rem)}
h2{font-size:clamp(1.4rem,2.6vw,1.9rem);margin-top:2.25rem;padding-bottom:.35rem;border-bottom:2px solid var(--ks-border)}
h3{font-size:1.2rem}
h4{font-size:1.05rem}
p{margin:0 0 1.05rem;max-width:65ch}
a{color:var(--ks-primary);text-decoration:underline;text-underline-offset:3px;text-decoration-thickness:2px}
a:hover{text-decoration-thickness:3px}
a:focus-visible,button:focus-visible,summary:focus-visible,[tabindex]:focus-visible{background:var(--ks-focus);color:#0B0C0C;outline:3px solid var(--ks-focus);outline-offset:0;box-shadow:0 -2px var(--ks-focus),0 4px #0B0C0C;text-decoration:none}
img{max-width:100%;height:auto;display:block}
.ks-skip{position:absolute;left:-9999px;top:0;background:var(--ks-focus);color:#0B0C0C;padding:.85rem 1.25rem;font-weight:700;z-index:1000;text-decoration:underline}
.ks-skip:focus{left:0;right:0}
.ks-container{width:100%;max-width:64rem;margin:0 auto;padding:0 clamp(.75rem,3vw,1.25rem)}
.ks-preview-bar{background:#0B0C0C;color:#FFDD00;padding:.65rem 0;border-bottom:4px solid #FFDD00;font-size:.95rem}
.ks-preview-inner{display:flex;flex-wrap:wrap;gap:.75rem;align-items:center;justify-content:space-between}
.ks-preview-btn{background:#FFDD00;color:#0B0C0C;border:2px solid #0B0C0C;padding:.35rem .9rem;font-weight:700;cursor:pointer;font-size:.9rem}
.ks-header{background:var(--ks-surface);border-top:8px solid var(--ks-primary);border-bottom:2px solid var(--ks-ink);padding:1rem 0}
.ks-header-inner{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem}
.ks-brand{display:flex;align-items:center;gap:.75rem;text-decoration:none;color:var(--ks-ink);font-weight:700;font-size:1.35rem}
.ks-brand img{height:44px;width:auto}
.ks-nav{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem 1.15rem}
.ks-nav a{text-decoration:none;font-weight:700;padding:.4rem .2rem;color:var(--ks-ink);border-bottom:3px solid transparent}
.ks-nav a:hover{border-bottom-color:var(--ks-ink)}
.ks-nav a[aria-current="page"]{color:var(--ks-primary);border-bottom:4px solid var(--ks-primary)}
.ks-btn{display:inline-flex;align-items:center;gap:.45rem;background:var(--ks-primary);color:var(--ks-primary-ink);padding:.65rem 1.25rem;border-radius:0;text-decoration:none;font-weight:700;border:2px solid var(--ks-primary);box-shadow:0 2px 0 #0B0C0C}
.ks-btn:hover{filter:brightness(1.08)}
.ks-btn-accent{background:var(--ks-accent);color:var(--ks-accent-ink);border-color:var(--ks-accent)}
.ks-btn-outline{background:var(--ks-surface);color:var(--ks-primary);border:2px solid var(--ks-primary);box-shadow:none}
.ks-lang{display:flex;flex-wrap:wrap;gap:.5rem;font-size:.9rem;align-items:center}
.ks-lang a{padding:.25rem .5rem;border:2px solid var(--ks-ink);text-decoration:none;color:var(--ks-ink);font-weight:700}
.ks-lang a[aria-current="true"]{background:var(--ks-primary);color:var(--ks-primary-ink);border-color:var(--ks-primary)}
main{flex:1;padding:2.25rem 0 3.5rem}
.ks-hero,.ks-block-hero{background:var(--ks-surface-alt);border-left:8px solid var(--ks-primary);padding:clamp(1.25rem,4vw,2.5rem);margin-bottom:2.25rem}
.ks-block-hero-media{margin-top:1.25rem;border:1px solid var(--ks-border)}
.ks-hero-lead{font-size:1.2rem;color:var(--ks-ink-muted);margin-bottom:1.25rem}
.ks-hero-actions{display:flex;flex-wrap:wrap;gap:.85rem}
.ks-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr));gap:1.25rem;margin-top:1.25rem}
.ks-card{background:var(--ks-surface);border:2px solid var(--ks-border);border-top:4px solid var(--ks-primary);padding:1.25rem;display:flex;flex-direction:column;gap:.5rem}
.ks-card img{aspect-ratio:16/10;object-fit:cover;margin-bottom:.4rem}
.ks-meta{font-size:.9rem;color:var(--ks-ink-muted)}
.ks-badge{display:inline-block;font-size:.82rem;font-weight:700;text-transform:uppercase;letter-spacing:.03em;padding:.2rem .55rem;background:var(--ks-surface-alt);color:var(--ks-ink);border:1px solid var(--ks-ink);width:fit-content}
.ks-badge-urgent{background:var(--ks-accent);color:var(--ks-accent-ink);border-color:var(--ks-accent)}
.ks-giftaid-badge{display:inline-block;font-size:.88rem;font-weight:700;padding:.25rem .65rem;background:var(--ks-surface);color:var(--ks-accent);border:2px solid var(--ks-accent);width:fit-content;margin-bottom:.75rem}
.ks-prose{max-width:65ch}
.ks-prose ul,.ks-prose ol{padding-left:1.5rem;margin:0 0 1rem}
.ks-prose blockquote{border-left:6px solid var(--ks-border);margin:1.25rem 0;padding:.35rem 0 .35rem 1rem;color:var(--ks-ink)}
.ks-prose table{width:100%;border-collapse:collapse;margin:1rem 0;display:block;overflow-x:auto}
.ks-prose th,.ks-prose td{border:1px solid var(--ks-border);padding:.6rem .8rem;text-align:left}
progress.ks-progress{display:block;width:100%;height:14px;appearance:none;-webkit-appearance:none;background:var(--ks-surface-alt);border:2px solid var(--ks-ink);overflow:hidden;margin:.5rem 0}
progress.ks-progress::-webkit-progress-bar{background:var(--ks-surface-alt)}
progress.ks-progress::-webkit-progress-value{background:var(--ks-primary)}
progress.ks-progress::-moz-progress-bar{background:var(--ks-primary)}
.ks-block{margin:2.5rem 0}
.ks-block:first-child{margin-top:0}
.ks-block-cta{background:var(--ks-surface-alt);border:2px solid var(--ks-ink);border-left:8px solid var(--ks-primary);padding:clamp(1.25rem,3vw,2rem)}
.ks-cta-donate{border-left-color:var(--ks-accent)}
.ks-cta-get_help{background:var(--ks-surface);border-left-color:var(--ks-primary)}
.ks-stats-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:1rem;margin:1.25rem 0 0;padding:0}
.ks-stat-item{background:var(--ks-surface);border:2px solid var(--ks-border);border-left:6px solid var(--ks-primary);padding:1.25rem;display:flex;flex-direction:column;gap:.25rem}
.ks-stat-value{font-size:clamp(1.85rem,3.2vw,2.4rem);font-weight:700;color:var(--ks-primary);margin:0;order:-1}
.ks-stat-label{font-weight:700;color:var(--ks-ink);margin:0}
.ks-stat-context{font-size:.9rem;color:var(--ks-ink-muted);margin:0}
.ks-faq-list{display:flex;flex-direction:column;gap:.75rem;margin-top:1.25rem}
.ks-faq-item{background:var(--ks-surface);border:2px solid var(--ks-border);border-left:5px solid var(--ks-primary);padding:.9rem 1.15rem}
.ks-faq-item summary{font-weight:700;cursor:pointer;color:var(--ks-primary);text-decoration:underline;padding:.15rem 0}
.ks-faq-item[open] summary{margin-bottom:.75rem}
.ks-doc-list{list-style:none;padding:0;margin:1.25rem 0 0;display:flex;flex-direction:column;gap:.85rem}
.ks-doc-item{background:var(--ks-surface);border:2px solid var(--ks-border);padding:1rem 1.25rem;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.75rem 1.25rem}
.ks-doc-meta{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin-top:.3rem}
.ks-contact-list{list-style:none;padding:0;margin:.75rem 0 0;display:flex;flex-direction:column;gap:.55rem}
.ks-footer{background:var(--ks-surface-alt);border-top:2px solid var(--ks-ink);padding:2.5rem 0;font-size:.94rem;color:var(--ks-ink-muted)}
.ks-footer-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:1.5rem;margin-bottom:1.5rem}
.ks-footer h2{font-size:1.05rem;margin:0 0 .6rem;padding:0;border:none;color:var(--ks-ink)}
.ks-footer ul{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:.4rem}
.ks-footer-note{margin-bottom:.75rem;color:var(--ks-ink);font-weight:600}
.ks-legal{border-top:1px solid var(--ks-border);padding-top:1rem;font-size:.88rem;color:var(--ks-ink)}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`.trim();
