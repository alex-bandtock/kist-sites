import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import {
  KIST_SITES_APPLE_TOUCH_ICON_PNG,
  KIST_SITES_FAVICON_ICO,
  KIST_SITES_FAVICON_PNG_32,
  KIST_SITES_FAVICON_SVG,
} from '../assets/favicons.js';
import { hashOpaqueToken } from '../crypto/secrets.js';
import type { AuthStore } from '../db/index.js';
import { ADMIN_SESSION_COOKIE_NAME } from '../middleware/auth.js';
import type { HostVariables } from '../middleware/host.js';
import type { SecurityVariables } from '../middleware/security.js';

type LandingVariables = HostVariables & SecurityVariables;

export interface LandingSessionInfo {
  authenticated: boolean;
  email?: string;
  role?: string;
}

export interface LandingRoutesDeps {
  authStore: AuthStore;
  kistCmsBaseUrl: string;
  subdomainSuffix: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeExternalUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    }
  } catch {
    // Fallback below
  }
  return 'https://kistcms.uk';
}

const LANDING_CSS = `
:root {
  --parchment: #faf7f2;
  --ivory: #ffffff;
  --linen: #f2ece2;
  --stone: #ded6c8;
  --ink: #141917;
  --muted: #4b5550;
  --pine: #164436;
  --pine-deep: #0f3026;
  --pine-soft: #e6efe9;
  --amber: #b45309;
  --amber-soft: #fef3c7;
  --civic: #0b3d91;
  --beacon: #8a1f2d;
  --danger: #991b1b;
  --danger-bg: #fef2f2;
  --ok: #166534;
  --ok-bg: #f0fdf4;
  --serif: 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif;
  --sans: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  --radius: 12px;
  --radius-sm: 8px;
  --shadow-lg: 0 24px 60px -20px rgba(20, 25, 23, 0.16), 0 4px 16px -6px rgba(20, 25, 23, 0.08);
  --shadow-sm: 0 2px 10px -4px rgba(20, 25, 23, 0.08);
}

*, *::before, *::after {
  box-sizing: border-box;
}

html {
  scroll-behavior: smooth;
}

body {
  margin: 0;
  background: var(--parchment);
  color: var(--ink);
  font-family: var(--sans);
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}

a {
  color: var(--pine);
  text-underline-offset: 3px;
}

a:focus-visible,
button:focus-visible,
[tabindex="0"]:focus-visible {
  outline: 3px solid #ffdd00;
  outline-offset: 2px;
  box-shadow: 0 0 0 5px var(--ink);
}

.kl-skip {
  position: absolute;
  left: -9999px;
  top: 0;
  z-index: 100;
  padding: 0.75rem 1.25rem;
  background: var(--ink);
  color: #ffffff;
  font-weight: 700;
  text-decoration: none;
}

.kl-skip:focus {
  left: 0.75rem;
  top: 0.75rem;
}

.kl-container {
  width: min(1160px, 100% - 2.5rem);
  margin-inline: auto;
}

/* Header */
.kl-header {
  position: sticky;
  top: 0;
  z-index: 40;
  background: rgba(250, 247, 242, 0.92);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--stone);
}

.kl-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 70px;
  flex-wrap: wrap;
  padding-block: 0.6rem;
}

.kl-brand {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  text-decoration: none;
  color: var(--ink);
  font-weight: 700;
  letter-spacing: -0.015em;
  font-size: 1.05rem;
}

.kl-brand-mark {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  background: var(--pine);
  color: #faf7f2;
  display: grid;
  place-items: center;
  flex: none;
}

.kl-nav-links {
  display: flex;
  align-items: center;
  gap: 1.4rem;
  flex-wrap: wrap;
}

.kl-nav-links a {
  color: var(--muted);
  text-decoration: none;
  font-size: 0.93rem;
  font-weight: 500;
  transition: color 0.15s ease;
}

.kl-nav-links a:hover {
  color: var(--ink);
}

.kl-nav-actions {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  flex-wrap: wrap;
}

.kl-session-chip {
  font-size: 0.82rem;
  color: var(--pine-deep);
  background: var(--pine-soft);
  padding: 0.32rem 0.65rem;
  border-radius: 999px;
  font-weight: 600;
  border: 1px solid #c3d8cb;
}

.kl-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  padding: 0.62rem 1.15rem;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  font: inherit;
  font-size: 0.94rem;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.kl-btn-primary {
  background: var(--pine);
  color: #faf7f2;
}

.kl-btn-primary:hover {
  background: var(--pine-deep);
}

.kl-btn-secondary {
  background: var(--ivory);
  color: var(--ink);
  border-color: var(--stone);
}

.kl-btn-secondary:hover {
  background: var(--linen);
  border-color: #c8beae;
}

.kl-btn-lg {
  padding: 0.82rem 1.45rem;
  font-size: 1rem;
}

.kl-btn-sm {
  padding: 0.38rem 0.72rem;
  font-size: 0.83rem;
}

.kl-inline-form {
  margin: 0;
  display: inline-flex;
}

.kl-convert-actions {
  margin-top: 0.85rem;
}

.kl-alert {
  margin-top: 1.25rem;
  padding: 0.85rem 1.1rem;
  border-radius: var(--radius-sm);
  background: var(--danger-bg);
  color: var(--danger);
  border: 1px solid #fecaca;
  font-size: 0.94rem;
}

/* Hero */
.kl-hero {
  padding: 4.5rem 0 4rem;
}

.kl-hero-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.18fr);
  gap: 3rem;
  align-items: center;
}

@media (max-width: 960px) {
  .kl-hero {
    padding: 3rem 0 3rem;
  }
  .kl-hero-grid {
    grid-template-columns: 1fr;
    gap: 2.25rem;
  }
}

.kl-hero-title {
  font-family: var(--serif);
  font-size: clamp(2.45rem, 4.6vw, 3.85rem);
  line-height: 1.08;
  letter-spacing: -0.025em;
  margin: 0 0 1.25rem;
  color: var(--ink);
}

.kl-hero-copy {
  font-size: 1.12rem;
  color: var(--muted);
  margin: 0 0 1.85rem;
  max-width: 52ch;
}

.kl-hero-ctas {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
  margin-bottom: 1.65rem;
}

.kl-hero-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 1.25rem;
  margin: 0;
  padding: 1rem 0 0;
  border-top: 1px solid var(--stone);
  font-size: 0.88rem;
  color: var(--muted);
}

.kl-hero-facts strong {
  color: var(--ink);
}

/* Interactive Hero Demo Window */
.kl-demo-shell {
  background: var(--ivory);
  border: 1px solid var(--stone);
  border-radius: var(--radius);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
  --demo-brand: var(--pine);
  --demo-accent: var(--amber);
  --demo-font: var(--serif);
  --demo-radius: 8px;
}

.kl-demo-shell[data-theme="civic"] {
  --demo-brand: var(--civic);
  --demo-accent: #1d70b8;
  --demo-font: var(--sans);
  --demo-radius: 0px;
}

.kl-demo-shell[data-theme="beacon"] {
  --demo-brand: var(--beacon);
  --demo-accent: #b45309;
  --demo-font: var(--serif);
  --demo-radius: 12px;
}

.kl-demo-chrome {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.65rem 0.9rem;
  background: var(--linen);
  border-bottom: 1px solid var(--stone);
  flex-wrap: wrap;
}

.kl-demo-dots {
  display: flex;
  gap: 0.35rem;
  align-items: center;
}

.kl-demo-dot {
  width: 9px;
  height: 9px;
  border-radius: 999px;
  background: #c5bcad;
}

.kl-demo-url {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.78rem;
  color: var(--muted);
  background: var(--ivory);
  padding: 0.22rem 0.65rem;
  border-radius: 6px;
  border: 1px solid var(--stone);
}

.kl-demo-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem;
  padding: 0.65rem 0.9rem;
  background: #fcfaf6;
  border-bottom: 1px solid var(--stone);
  flex-wrap: wrap;
}

.kl-theme-picks {
  display: flex;
  gap: 0.4rem;
  flex-wrap: wrap;
}

.kl-pick-btn {
  border: 1px solid var(--stone);
  background: var(--ivory);
  color: var(--ink);
  font: inherit;
  font-size: 0.8rem;
  font-weight: 600;
  padding: 0.28rem 0.65rem;
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.kl-pick-btn[aria-pressed="true"] {
  background: var(--demo-brand);
  color: #ffffff;
  border-color: var(--demo-brand);
}

.kl-demo-stage {
  display: grid;
  grid-template-columns: 180px 1fr;
  min-height: 315px;
}

@media (max-width: 600px) {
  .kl-demo-stage {
    grid-template-columns: 1fr;
  }
}

.kl-demo-sidebar {
  background: #f8f5ef;
  border-right: 1px solid var(--stone);
  padding: 0.85rem;
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  font-size: 0.8rem;
}

@media (max-width: 600px) {
  .kl-demo-sidebar {
    border-right: 0;
    border-bottom: 1px solid var(--stone);
  }
}

.kl-demo-sidebar-label {
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--muted);
  font-weight: 700;
}

.kl-demo-mini-item {
  padding: 0.35rem 0.55rem;
  border-radius: 6px;
  color: var(--muted);
  font-weight: 500;
}

.kl-demo-mini-item-active {
  background: var(--ivory);
  color: var(--ink);
  font-weight: 600;
  border: 1px solid var(--stone);
}

.kl-demo-sync-note {
  margin-top: auto;
  padding: 0.5rem;
  border-radius: 6px;
  background: var(--ok-bg);
  color: var(--ok);
  border: 1px solid #bbf7d0;
  font-size: 0.74rem;
  font-weight: 600;
}

.kl-demo-canvas {
  display: flex;
  flex-direction: column;
  background: var(--ivory);
}

.kl-site-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.85rem 1.2rem;
  background: var(--demo-brand);
  color: #ffffff;
  transition: background-color 0.3s ease;
}

.kl-site-wordmark {
  font-family: var(--demo-font);
  font-weight: 700;
  font-size: 0.98rem;
}

.kl-site-donate {
  background: #ffffff;
  color: var(--demo-brand);
  font-size: 0.76rem;
  font-weight: 700;
  padding: 0.3rem 0.65rem;
  border-radius: var(--demo-radius);
  transition: border-radius 0.25s ease, color 0.3s ease;
}

.kl-site-body {
  padding: 1.35rem 1.2rem;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.kl-site-headline {
  font-family: var(--demo-font);
  font-size: 1.55rem;
  line-height: 1.18;
  margin: 0;
  min-height: 2.4em;
  color: var(--ink);
  letter-spacing: -0.02em;
}

.kl-caret {
  display: inline-block;
  width: 2px;
  height: 1.05em;
  background: var(--demo-brand);
  vertical-align: -0.15em;
  margin-left: 2px;
  opacity: 0;
}

.kl-demo-shell[data-paused="false"] .kl-caret {
  @media (prefers-reduced-motion: no-preference) {
    opacity: 1;
    animation: kl-blink 1.1s steps(2, start) infinite;
  }
}

@keyframes kl-blink {
  0%, 49% { opacity: 1; }
  50%, 100% { opacity: 0; }
}

.kl-site-sub {
  margin: 0;
  font-size: 0.88rem;
  color: var(--muted);
}

.kl-site-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.65rem;
  margin-top: 0.25rem;
}

.kl-site-mini-card {
  border: 1px solid var(--stone);
  border-radius: var(--demo-radius);
  padding: 0.65rem 0.75rem;
  background: #faf9f6;
  transition: border-radius 0.25s ease;
}

.kl-site-mini-card strong {
  display: block;
  font-size: 0.82rem;
  color: var(--ink);
  margin-bottom: 0.15rem;
}

.kl-site-mini-card span {
  font-size: 0.76rem;
  color: var(--muted);
}

.kl-site-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.6rem 1.2rem;
  border-top: 1px solid var(--stone);
  background: #f8f5ef;
  font-size: 0.74rem;
  color: var(--muted);
  flex-wrap: wrap;
}

.kl-contrast-chip {
  font-weight: 700;
  padding: 0.15rem 0.45rem;
  border-radius: 4px;
  background: var(--ok-bg);
  color: var(--ok);
  border: 1px solid #bbf7d0;
}

/* Section wrapper */
.kl-section {
  padding: 4.25rem 0;
  border-top: 1px solid var(--stone);
}

.kl-section-alt {
  background: var(--ivory);
}

.kl-section-head {
  max-width: 64ch;
  margin-bottom: 2.25rem;
}

.kl-section-head h2 {
  font-family: var(--serif);
  font-size: clamp(1.85rem, 3.2vw, 2.55rem);
  letter-spacing: -0.02em;
  line-height: 1.15;
  margin: 0 0 0.7rem;
}

.kl-section-head p {
  margin: 0;
  color: var(--muted);
  font-size: 1.04rem;
}

/* Scroll-driven reveals (progressive enhancement per Modern Web Guidance) */
@media (prefers-reduced-motion: no-preference) {
  @supports ((animation-timeline: view()) and (animation-range: entry)) {
    @keyframes kl-reveal {
      from {
        opacity: 0.15;
        transform: translateY(20px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    .kl-reveal {
      animation: kl-reveal auto linear backwards;
      animation-timeline: view();
      animation-range: entry 0% entry 65%;
    }
  }
}

.kl-reveal-fallback {
  opacity: 0.18;
  transform: translateY(18px);
  transition: opacity 0.55s ease, transform 0.55s ease;
}

.kl-reveal-fallback.kl-in-view {
  opacity: 1;
  transform: translateY(0);
}

/* Accessible Tabs */
.kl-tablist {
  display: flex;
  overflow-x: auto;
  gap: 0.25rem;
  border-bottom: 1px solid var(--stone);
  margin-bottom: 1.5rem;
  scroll-snap-type: inline proximity;
}

.kl-tab {
  position: relative;
  flex: none;
  background: transparent;
  border: 0;
  padding: 0.85rem 1.15rem;
  font: inherit;
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--muted);
  cursor: pointer;
  scroll-snap-align: start;
  transition: color 0.15s ease;
}

.kl-tab:hover {
  color: var(--ink);
}

.kl-tab[aria-selected="true"] {
  color: var(--pine);
}

.kl-tab[aria-selected="true"]::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  border-block-end: 3px solid var(--pine);
}

.kl-tabpanel-grid {
  display: grid;
}

.kl-tabpanel {
  grid-area: 1 / 1;
}

.kl-panel-inner {
  background: var(--parchment);
  border: 1px solid var(--stone);
  border-radius: var(--radius);
  padding: 1.6rem;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  gap: 1.75rem;
  align-items: start;
}

@media (max-width: 820px) {
  .kl-panel-inner {
    grid-template-columns: 1fr;
  }
}

.kl-panel-inner h3 {
  font-family: var(--serif);
  font-size: 1.45rem;
  margin: 0 0 0.55rem;
}

.kl-panel-inner p {
  margin: 0 0 1rem;
  color: var(--muted);
}

/* Tab 1: Block Builder Demo */
.kl-block-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.kl-block-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  background: var(--ivory);
  border: 1px solid var(--stone);
  border-left: 4px solid var(--pine);
  border-radius: 6px;
  padding: 0.6rem 0.75rem;
  font-size: 0.88rem;
  font-weight: 600;
}

.kl-block-actions {
  display: flex;
  gap: 0.3rem;
}

.kl-preview-stack {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  background: var(--ivory);
  border: 1px solid var(--stone);
  border-radius: 8px;
  padding: 1rem;
}

.kl-preview-band {
  border: 1px solid var(--stone);
  border-radius: 6px;
  padding: 0.75rem 0.9rem;
  background: #faf9f6;
}

.kl-preview-band strong {
  display: block;
  font-size: 0.9rem;
}

.kl-preview-band span {
  font-size: 0.8rem;
  color: var(--muted);
}

.kl-home-badge {
  display: inline-block;
  margin-top: 0.75rem;
  padding: 0.35rem 0.65rem;
  border-radius: 6px;
  background: var(--pine-soft);
  color: var(--pine-deep);
  font-size: 0.82rem;
  font-weight: 600;
}

/* Tab 2: WCAG Demo */
.kl-swatch-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
  margin-bottom: 1rem;
}

.kl-swatch-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.55rem 0.85rem;
  border: 2px solid var(--stone);
  border-radius: var(--radius-sm);
  background: var(--ivory);
  color: var(--ink);
  font: inherit;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
}

.kl-swatch-btn[aria-pressed="true"] {
  border-color: var(--ink);
}

.kl-swatch-dot {
  width: 18px;
  height: 18px;
  border-radius: 4px;
  border: 1px solid rgba(0, 0, 0, 0.2);
}

.kl-dot-pine { background: #1b4d3e; }
.kl-dot-blue { background: #0b3d91; }
.kl-dot-yellow { background: #ffdd00; }

.kl-wcag-preview {
  background: var(--ivory);
  border: 1px solid var(--stone);
  border-radius: 8px;
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.kl-wcag-cta {
  display: inline-flex;
  align-self: flex-start;
  padding: 0.65rem 1.2rem;
  border-radius: 6px;
  font-weight: 700;
  color: #ffffff;
  background: #1b4d3e;
  transition: background-color 0.2s ease, color 0.2s ease;
}

.kl-wcag-preview[data-swatch="blue"] .kl-wcag-cta {
  background: #0b3d91;
}

.kl-wcag-preview[data-swatch="yellow"] .kl-wcag-cta {
  background: #ffdd00;
  color: #ffffff;
  text-shadow: none;
}

.kl-wcag-meter {
  font-weight: 700;
  padding: 0.55rem 0.8rem;
  border-radius: 6px;
  font-size: 0.9rem;
}

.kl-meter-pass {
  background: var(--ok-bg);
  color: var(--ok);
  border: 1px solid #bbf7d0;
}

.kl-meter-fail {
  background: var(--danger-bg);
  color: var(--danger);
  border: 1px solid #fecaca;
}

/* Tab 3: Locales Demo */
.kl-locale-row {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-bottom: 1rem;
}

.kl-locale-card {
  background: var(--ivory);
  border: 1px solid var(--stone);
  border-radius: 8px;
  padding: 1.25rem;
}

.kl-locale-card h4 {
  font-family: var(--serif);
  font-size: 1.35rem;
  margin: 0 0 0.45rem;
}

.kl-locale-card p {
  margin: 0 0 0.75rem;
  color: var(--muted);
}

/* Tab 4: Edge Publish Pipeline */
.kl-pipeline {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0.6rem;
  align-items: stretch;
  position: relative;
}

@media (max-width: 720px) {
  .kl-pipeline {
    grid-template-columns: 1fr;
  }
}

.kl-pipe-step {
  background: var(--ivory);
  border: 1px solid var(--stone);
  border-radius: 8px;
  padding: 0.85rem 0.65rem;
  text-align: center;
  position: relative;
}

.kl-pipe-step strong {
  display: block;
  font-size: 0.82rem;
  margin-bottom: 0.25rem;
}

.kl-pipe-step span {
  font-size: 0.74rem;
  color: var(--muted);
}

.kl-pipe-step-active {
  border-color: var(--pine);
  background: var(--pine-soft);
}

.kl-pipe-progress {
  height: 6px;
  border-radius: 999px;
  background: #e5dfd3;
  overflow: hidden;
  margin-top: 1rem;
}

.kl-pipe-bar {
  height: 100%;
  width: 100%;
  background: var(--pine);
  transform-origin: left center;
  transform: scaleX(0.2);
}

.kl-pipe-bar-running {
  @media (prefers-reduced-motion: no-preference) {
    animation: kl-pipe-sweep 2.2s ease-in-out forwards;
  }
}

@keyframes kl-pipe-sweep {
  0% { transform: scaleX(0.12); }
  50% { transform: scaleX(0.68); }
  100% { transform: scaleX(1); }
}

/* Pillars grid */
.kl-pillars {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1.5rem;
}

@media (max-width: 820px) {
  .kl-pillars {
    grid-template-columns: 1fr;
  }
}

.kl-pillar {
  background: var(--ivory);
  border: 1px solid var(--stone);
  border-radius: var(--radius);
  padding: 1.5rem;
  box-shadow: var(--shadow-sm);
}

.kl-pillar-num {
  font-family: var(--serif);
  font-size: 1.7rem;
  color: var(--pine);
  margin-bottom: 0.35rem;
}

.kl-pillar h3 {
  font-size: 1.12rem;
  margin: 0 0 0.45rem;
}

.kl-pillar p {
  margin: 0;
  color: var(--muted);
  font-size: 0.94rem;
}

/* CTA Band */
.kl-cta-band {
  background: var(--pine-deep);
  color: #faf7f2;
  padding: 3.75rem 0;
  border-top: 1px solid #0b241c;
}

.kl-cta-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2rem;
  flex-wrap: wrap;
}

.kl-cta-inner h2 {
  font-family: var(--serif);
  font-size: clamp(1.7rem, 2.8vw, 2.3rem);
  margin: 0 0 0.5rem;
  line-height: 1.18;
}

.kl-cta-inner p {
  margin: 0;
  color: #d6e4dc;
  max-width: 54ch;
}

.kl-btn-light {
  background: #faf7f2;
  color: var(--pine-deep);
}

.kl-btn-light:hover {
  background: #ffffff;
}

/* Footer */
.kl-footer {
  padding: 2.25rem 0;
  border-top: 1px solid var(--stone);
  font-size: 0.88rem;
  color: var(--muted);
}

.kl-footer-inner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
}

.kl-footer-links {
  display: flex;
  gap: 1.25rem;
  flex-wrap: wrap;
}
`;

const LANDING_JS = `
(() => {
  // 1. Hero animated theme switcher & headline typing demo
  const shell = document.getElementById('hero-demo');
  const headlineEl = document.getElementById('hero-demo-headline');
  const subEl = document.getElementById('hero-demo-sub');
  const contrastEl = document.getElementById('hero-demo-contrast');
  const pauseBtn = document.getElementById('hero-demo-pause');
  const themeBtns = Array.from(document.querySelectorAll('[data-demo-theme]'));

  const themes = [
    {
      id: 'cairn',
      headline: 'Warm meals & advice for every neighbour.',
      sub: 'Open Tuesday to Friday in Leith. Free, confidential support with no referral needed.',
      contrast: 'AAA 9.2:1',
    },
    {
      id: 'civic',
      headline: 'Clear, accessible community support.',
      sub: 'Plain-English guidance on housing, energy bills, and weekly food boxes across Edinburgh.',
      contrast: 'AAA 10.6:1',
    },
    {
      id: 'beacon',
      headline: 'Help keep our winter warm room open.',
      sub: 'Every £20 gift funds hot dinners for four families — plus 25% extra with UK Gift Aid.',
      contrast: 'AAA 8.1:1',
    },
  ];

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let themeIndex = 0;
  let paused = reducedMotion;
  let cycleTimer = null;
  let typeTimer = null;

  function applyTheme(idx, instant) {
    const t = themes[idx];
    if (!shell || !headlineEl || !subEl || !contrastEl || !t) return;
    themeIndex = idx;
    shell.setAttribute('data-theme', t.id);
    contrastEl.textContent = t.contrast;
    subEl.textContent = t.sub;
    themeBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-demo-theme') === t.id ? 'true' : 'false');
    });
    if (typeTimer) {
      window.clearInterval(typeTimer);
      typeTimer = null;
    }
    if (instant || reducedMotion || paused) {
      headlineEl.textContent = t.headline;
      return;
    }
    headlineEl.textContent = '';
    let i = 0;
    typeTimer = window.setInterval(() => {
      i += 1;
      headlineEl.textContent = t.headline.slice(0, i);
      if (i >= t.headline.length) {
        window.clearInterval(typeTimer);
        typeTimer = null;
      }
    }, 34);
  }

  function startCycle() {
    if (cycleTimer) window.clearInterval(cycleTimer);
    if (paused) return;
    cycleTimer = window.setInterval(() => {
      applyTheme((themeIndex + 1) % themes.length, false);
    }, 4800);
  }

  if (shell) {
    shell.setAttribute('data-paused', paused ? 'true' : 'false');
    if (pauseBtn) {
      pauseBtn.textContent = paused ? 'Play demo' : 'Pause demo';
      pauseBtn.addEventListener('click', () => {
        paused = !paused;
        shell.setAttribute('data-paused', paused ? 'true' : 'false');
        pauseBtn.textContent = paused ? 'Play demo' : 'Pause demo';
        if (paused) {
          if (cycleTimer) {
            window.clearInterval(cycleTimer);
            cycleTimer = null;
          }
          if (typeTimer) {
            window.clearInterval(typeTimer);
            typeTimer = null;
          }
          if (headlineEl) headlineEl.textContent = themes[themeIndex].headline;
        } else {
          startCycle();
        }
      });
    }
    themeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-demo-theme');
        const nextIdx = themes.findIndex((x) => x.id === id);
        if (nextIdx >= 0) {
          applyTheme(nextIdx, paused);
          startCycle();
        }
      });
    });
    applyTheme(0, true);
    startCycle();
  }

  // 2. Accessible 4-tab interactive feature demo
  const tabs = Array.from(document.querySelectorAll('.kl-tab'));
  const panels = Array.from(document.querySelectorAll('.kl-tabpanel'));

  function selectTab(targetTab, focusTab) {
    tabs.forEach((tab, idx) => {
      const active = tab === targetTab;
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.setAttribute('tabindex', active ? '0' : '-1');
      const panel = panels[idx];
      if (panel) {
        if (active) {
          panel.removeAttribute('hidden');
          panel.setAttribute('tabindex', '0');
        } else {
          panel.setAttribute('hidden', 'until-found');
          panel.removeAttribute('tabindex');
        }
      }
    });
    if (focusTab) targetTab.focus();
  }

  tabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => selectTab(tab, false));
    tab.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        selectTab(tabs[(idx + 1) % tabs.length], true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        selectTab(tabs[(idx - 1 + tabs.length) % tabs.length], true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        selectTab(tabs[0], true);
      } else if (e.key === 'End') {
        e.preventDefault();
        selectTab(tabs[tabs.length - 1], true);
      }
    });
  });

  panels.forEach((panel, idx) => {
    panel.addEventListener('beforematch', () => {
      if (tabs[idx]) selectTab(tabs[idx], false);
    });
  });

  // 3. Tab 1: Block reorder & Convert to page demo
  const blocks = [
    { id: 'hero', title: 'Hero Banner', desc: 'Main welcome headline & primary Get Help CTA' },
    { id: 'stats', title: 'Impact Stats', desc: '14,200 meals shared · 95 volunteers · 100% free' },
    { id: 'events', title: 'Upcoming Events', desc: 'Live feed synced from Kist CMS Event entries' },
  ];
  const blockListEl = document.getElementById('demo-block-list');
  const blockPreviewEl = document.getElementById('demo-block-preview');
  const convertBtn = document.getElementById('demo-convert-btn');
  const convertStatus = document.getElementById('demo-convert-status');

  function renderBlocks() {
    if (!blockListEl || !blockPreviewEl) return;
    blockListEl.innerHTML = '';
    blockPreviewEl.innerHTML = '';
    blocks.forEach((blk, idx) => {
      const li = document.createElement('li');
      li.className = 'kl-block-row';
      const label = document.createElement('span');
      label.textContent = (idx + 1) + '. ' + blk.title;
      const actions = document.createElement('div');
      actions.className = 'kl-block-actions';

      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'kl-btn kl-btn-secondary kl-btn-sm';
      up.textContent = 'Up';
      up.disabled = idx === 0;
      up.addEventListener('click', () => {
        const tmp = blocks[idx - 1];
        blocks[idx - 1] = blocks[idx];
        blocks[idx] = tmp;
        renderBlocks();
      });

      const down = document.createElement('button');
      down.type = 'button';
      down.className = 'kl-btn kl-btn-secondary kl-btn-sm';
      down.textContent = 'Down';
      down.disabled = idx === blocks.length - 1;
      down.addEventListener('click', () => {
        const tmp = blocks[idx + 1];
        blocks[idx + 1] = blocks[idx];
        blocks[idx] = tmp;
        renderBlocks();
      });

      actions.appendChild(up);
      actions.appendChild(down);
      li.appendChild(label);
      li.appendChild(actions);
      blockListEl.appendChild(li);

      const band = document.createElement('div');
      band.className = 'kl-preview-band';
      const strong = document.createElement('strong');
      strong.textContent = blk.title;
      const span = document.createElement('span');
      span.textContent = blk.desc;
      band.appendChild(strong);
      band.appendChild(span);
      blockPreviewEl.appendChild(band);
    });
  }
  renderBlocks();

  if (convertBtn && convertStatus) {
    convertBtn.addEventListener('click', () => {
      convertBtn.disabled = true;
      convertBtn.textContent = 'Homepage converted';
      convertStatus.textContent = 'Now editable as page entry slug: "home" served at / in Kist CMS.';
      convertStatus.hidden = false;
    });
  }

  // 4. Tab 2: WCAG contrast checker demo
  const swatchMeta = {
    pine: { label: 'AAA Pass — 9.21:1 against white', ok: true, save: 'Save enabled' },
    blue: { label: 'AAA Pass — 10.64:1 against white', ok: true, save: 'Save enabled' },
    yellow: { label: 'FAIL — 1.32:1 against white (< 4.5:1)', ok: false, save: 'Save blocked for WCAG 2.1 AA' },
  };
  const wcagPreview = document.getElementById('demo-wcag-preview');
  const wcagMeter = document.getElementById('demo-wcag-meter');
  const wcagSave = document.getElementById('demo-wcag-save');
  const swatchBtns = Array.from(document.querySelectorAll('[data-swatch-pick]'));

  swatchBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-swatch-pick') || 'pine';
      const meta = swatchMeta[id];
      if (!meta || !wcagPreview || !wcagMeter || !wcagSave) return;
      wcagPreview.setAttribute('data-swatch', id);
      wcagMeter.textContent = meta.label;
      wcagMeter.className = 'kl-wcag-meter ' + (meta.ok ? 'kl-meter-pass' : 'kl-meter-fail');
      wcagSave.textContent = meta.save;
      wcagSave.disabled = !meta.ok;
      swatchBtns.forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
    });
  });

  // 5. Tab 3: UK Locales switcher demo
  const localeData = {
    'en-GB': {
      title: 'Community Pantry & Advice',
      body: 'Drop in every Tuesday and Friday for fresh groceries, hot drinks, and confidential support.',
      cta: 'View services',
    },
    gd: {
      title: 'Pantraidh Coimhearsnachd & Comhairle',
      body: 'Thig a-steach gach Dimàirt agus Dihaoine airson biadh ùr, deochan teth, agus taic dìomhair.',
      cta: 'Faic seirbheisean',
    },
    cy: {
      title: 'Pantri Cymunedol a Chyngor',
      body: 'Galwch heibio bob dydd Mawrth a dydd Gwener am fwyd ffres, diodydd poeth a chymorth cyfrinachol.',
      cta: 'Gweld gwasanaethau',
    },
  };
  const locBtns = Array.from(document.querySelectorAll('[data-locale-pick]'));
  const locTitle = document.getElementById('demo-locale-title');
  const locBody = document.getElementById('demo-locale-body');
  const locCta = document.getElementById('demo-locale-cta');

  locBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const code = btn.getAttribute('data-locale-pick') || 'en-GB';
      const data = localeData[code];
      if (!data || !locTitle || !locBody || !locCta) return;
      locTitle.textContent = data.title;
      locBody.textContent = data.body;
      locCta.textContent = data.cta;
      locBtns.forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
    });
  });

  // 6. Tab 4: Publish pipeline simulation
  const pubBtn = document.getElementById('demo-publish-btn');
  const pipeBar = document.getElementById('demo-pipe-bar');
  const pipeSteps = Array.from(document.querySelectorAll('[data-pipe-idx]'));
  const pipeStatus = document.getElementById('demo-pipe-status');

  if (pubBtn && pipeBar && pipeStatus) {
    pubBtn.addEventListener('click', () => {
      pubBtn.disabled = true;
      pipeSteps.forEach((s) => s.classList.remove('kl-pipe-step-active'));
      pipeBar.classList.remove('kl-pipe-bar-running');
      void pipeBar.offsetWidth;
      pipeBar.classList.add('kl-pipe-bar-running');
      pipeStatus.textContent = 'Publishing update from Kist Sites Editor…';

      let step = 0;
      const tick = window.setInterval(() => {
        if (pipeSteps[step]) pipeSteps[step].classList.add('kl-pipe-step-active');
        step += 1;
        if (step >= pipeSteps.length) {
          window.clearInterval(tick);
          pipeStatus.textContent = 'Live in London (europe-west2) — edge cache purged in ~420 ms.';
          pubBtn.disabled = false;
        }
      }, reducedMotion ? 10 : 420);
    });
  }

  // 7. Scroll reveal fallback for browsers without native scroll-driven animations
  if (
    !CSS.supports('(animation-timeline: view()) and (animation-range: entry)') &&
    window.matchMedia('(prefers-reduced-motion: no-preference)').matches
  ) {
    const targets = Array.from(document.querySelectorAll('.kl-reveal'));
    targets.forEach((el) => el.classList.add('kl-reveal-fallback'));
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('kl-in-view');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 },
    );
    targets.forEach((el) => io.observe(el));
  }
})();
`;

export function renderLandingHtml(params: {
  nonce: string;
  session: LandingSessionInfo;
  kistCmsBaseUrl: string;
  subdomainSuffix: string;
  authError?: string;
}): string {
  const safeCmsUrl = safeExternalUrl(params.kistCmsBaseUrl);
  const safeSuffix = escapeHtml(params.subdomainSuffix);
  const safeNonce = escapeHtml(params.nonce);

  const authErrorMessage =
    params.authError === 'no_access'
      ? 'Your Kist CMS account does not have editor or administrator access to an active charity space yet. Ask your space administrator for access.'
      : params.authError === 'not_configured'
        ? 'Shared sign-in between Kist Sites and Kist CMS is not configured on this server.'
        : null;

  const navActionHtml = params.session.authenticated
    ? `
      <span class="kl-session-chip">${escapeHtml(params.session.email || 'Signed in')}</span>
      <a class="kl-btn kl-btn-primary kl-btn-sm" href="/_admin">Open Site Editor</a>
      <form method="post" action="/auth/logout" class="kl-inline-form">
        <button type="submit" class="kl-btn kl-btn-secondary kl-btn-sm" id="nav-logout-btn">Sign out</button>
      </form>
    `
    : `<a class="kl-btn kl-btn-primary" href="/auth/login">Sign in with Kist CMS</a>`;

  const heroPrimaryCta = params.session.authenticated
    ? `<a class="kl-btn kl-btn-primary kl-btn-lg" href="/_admin">Open Site Editor</a>`
    : `<a class="kl-btn kl-btn-primary kl-btn-lg" href="/auth/login">Sign in with Kist CMS</a>`;

  return `<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <meta name="theme-color" content="#164436" media="(prefers-color-scheme: light)" />
  <meta name="theme-color" content="#141917" media="(prefers-color-scheme: dark)" />
  <title>Kist Sites — Accessible Websites &amp; All-in-One Editor for UK Charities</title>
  <meta name="description" content="Launch and edit a WCAG 2.1 AA/AAA charity website backed by Kist CMS. Hosted in London (europe-west2) with shared sign-in, visual page building, and UK charity blueprints." />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="icon" href="/favicon.ico" sizes="48x48" />
  <link rel="icon" href="/favicon-32x32.png" type="image/png" sizes="32x32" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />
  <style nonce="${safeNonce}">${LANDING_CSS}</style>
</head>
<body>
  <a class="kl-skip" href="#main-content">Skip to main content</a>

  <header class="kl-header">
    <div class="kl-container kl-nav">
      <a class="kl-brand" href="/">
        <span class="kl-brand-mark" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M3 10h18" />
            <path d="M9 10v10" />
          </svg>
        </span>
        <span>Kist Sites</span>
      </a>

      <nav class="kl-nav-links" aria-label="Primary">
        <a href="#demos">Interactive Demos</a>
        <a href="#why-kist">Why Kist Sites</a>
        <a href="${escapeHtml(safeCmsUrl)}" rel="noopener noreferrer">Kist CMS</a>
      </nav>

      <div class="kl-nav-actions">
        ${navActionHtml}
      </div>
    </div>
  </header>

  <main id="main-content">
    ${authErrorMessage ? `<div class="kl-container"><div class="kl-alert" role="alert">${escapeHtml(authErrorMessage)}</div></div>` : ''}

    <section class="kl-hero" aria-labelledby="hero-heading">
      <div class="kl-container kl-hero-grid">
        <div>
          <h1 id="hero-heading" class="kl-hero-title">Accessible websites for UK charities, edited in one calm place.</h1>
          <p class="kl-hero-copy">
            Kist Sites pairs an all-in-one visual editor and managed London hosting directly with your Kist CMS space. Update pages, services, events, Gift Aid appeals, and brand themes with one shared sign-in.
          </p>
          <div class="kl-hero-ctas">
            ${heroPrimaryCta}
            <a class="kl-btn kl-btn-secondary kl-btn-lg" href="#demos">Explore live demos</a>
          </div>
          <p class="kl-hero-facts">
            <span><strong>London (europe-west2)</strong> UK GDPR</span>
            <span><strong>WCAG 2.1 AA/AAA</strong> Guardrails</span>
            <span><strong>*.${safeSuffix}</strong> &amp; custom domains</span>
          </p>
        </div>

        <div class="kl-demo-shell" id="hero-demo" data-theme="cairn" data-paused="false" aria-label="Interactive charity site editor preview">
          <div class="kl-demo-chrome">
            <div class="kl-demo-dots" aria-hidden="true">
              <span class="kl-demo-dot"></span>
              <span class="kl-demo-dot"></span>
              <span class="kl-demo-dot"></span>
            </div>
            <span class="kl-demo-url">forth-pantry.${safeSuffix}</span>
            <button type="button" class="kl-btn kl-btn-secondary kl-btn-sm" id="hero-demo-pause">Pause demo</button>
          </div>

          <div class="kl-demo-controls">
            <div class="kl-theme-picks" role="group" aria-label="Preview charity theme">
              <button type="button" class="kl-pick-btn" data-demo-theme="cairn" aria-pressed="true">Cairn</button>
              <button type="button" class="kl-pick-btn" data-demo-theme="civic" aria-pressed="false">Civic AAA</button>
              <button type="button" class="kl-pick-btn" data-demo-theme="beacon" aria-pressed="false">Beacon</button>
            </div>
            <span class="kl-contrast-chip" id="hero-demo-contrast">AAA 9.2:1</span>
          </div>

          <div class="kl-demo-stage">
            <div class="kl-demo-sidebar" aria-hidden="true">
              <span class="kl-demo-sidebar-label">Kist Sites Editor</span>
              <div class="kl-demo-mini-item kl-demo-mini-item-active">Charity Profile</div>
              <div class="kl-demo-mini-item">Pages (8 blocks)</div>
              <div class="kl-demo-mini-item">Events &amp; Services</div>
              <div class="kl-demo-mini-item">Media &amp; Alt Text</div>
              <div class="kl-demo-mini-item">Appearance &amp; Brand</div>
              <div class="kl-demo-sync-note">Synced live with Kist CMS</div>
            </div>

            <div class="kl-demo-canvas">
              <div class="kl-site-header">
                <span class="kl-site-wordmark">Forth Community Pantry</span>
                <span class="kl-site-donate">Donate</span>
              </div>
              <div class="kl-site-body">
                <p class="kl-site-headline">
                  <span id="hero-demo-headline">Warm meals &amp; advice for every neighbour.</span><span class="kl-caret" aria-hidden="true"></span>
                </p>
                <p class="kl-site-sub" id="hero-demo-sub">Open Tuesday to Friday in Leith. Free, confidential support with no referral needed.</p>
                <div class="kl-site-cards">
                  <div class="kl-site-mini-card">
                    <strong>Tuesday Food Hub</strong>
                    <span>10:00 – 14:00 · Drop in</span>
                  </div>
                  <div class="kl-site-mini-card">
                    <strong>Winter Coat Appeal</strong>
                    <span>Gift Aid eligible</span>
                  </div>
                </div>
              </div>
              <div class="kl-site-footer">
                <span>OSCR SC049999</span>
                <span>Accessibility · Privacy</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="kl-section kl-section-alt" id="demos" aria-labelledby="demos-heading">
      <div class="kl-container kl-reveal">
        <div class="kl-section-head">
          <h2 id="demos-heading">Try the all-in-one editor before you sign in</h2>
          <p>Every feature below writes straight to your underlying Kist CMS space with full revision history, user attribution, and built-in UK accessibility checks.</p>
        </div>

        <div class="kl-tablist" role="tablist" aria-label="Kist Sites feature demos">
          <button type="button" class="kl-tab" role="tab" id="tab-builder" aria-selected="true" tabindex="0">Visual Page Builder</button>
          <button type="button" class="kl-tab" role="tab" id="tab-wcag" aria-selected="false" tabindex="-1">WCAG Contrast Gate</button>
          <button type="button" class="kl-tab" role="tab" id="tab-locales" aria-selected="false" tabindex="-1">UK Locales (en-GB / gd / cy)</button>
          <button type="button" class="kl-tab" role="tab" id="tab-publish" aria-selected="false" tabindex="-1">Instant Edge Publishing</button>
        </div>

        <div class="kl-tabpanel-grid">
          <div class="kl-tabpanel" role="tabpanel" aria-labelledby="tab-builder" tabindex="0">
            <div class="kl-panel-inner">
              <div>
                <h3>Reorder accessible blocks or convert your homepage</h3>
                <p>Start with our zero-config charity homepage, or click <strong>Convert to page</strong> to turn it into a standard Kist CMS <code>page</code> entry served at <code>/</code>.</p>
                <ul class="kl-block-list" id="demo-block-list" aria-label="Reorderable page blocks"></ul>
                <div class="kl-convert-actions">
                  <button type="button" class="kl-btn kl-btn-primary kl-btn-sm" id="demo-convert-btn">Convert to page</button>
                </div>
                <div id="demo-convert-status" class="kl-home-badge" role="status" hidden></div>
              </div>
              <div>
                <div class="kl-preview-stack" id="demo-block-preview" aria-live="polite" aria-label="Miniature page preview"></div>
              </div>
            </div>
          </div>

          <div class="kl-tabpanel" role="tabpanel" aria-labelledby="tab-wcag" hidden="until-found">
            <div class="kl-panel-inner">
              <div>
                <h3>Catch failing colour contrast before publishing</h3>
                <p>Pick a brand colour to see how Kist Sites checks luminance ratios against WCAG 2.1 AA/AAA automatically and blocks inaccessible saves.</p>
                <div class="kl-swatch-row" role="group" aria-label="Test brand colours">
                  <button type="button" class="kl-swatch-btn" data-swatch-pick="pine" aria-pressed="true">
                    <span class="kl-swatch-dot kl-dot-pine" aria-hidden="true"></span> #1B4D3E
                  </button>
                  <button type="button" class="kl-swatch-btn" data-swatch-pick="blue" aria-pressed="false">
                    <span class="kl-swatch-dot kl-dot-blue" aria-hidden="true"></span> #0B3D91
                  </button>
                  <button type="button" class="kl-swatch-btn" data-swatch-pick="yellow" aria-pressed="false">
                    <span class="kl-swatch-dot kl-dot-yellow" aria-hidden="true"></span> #FFDD00
                  </button>
                </div>
                <button type="button" class="kl-btn kl-btn-primary kl-btn-sm" id="demo-wcag-save">Save enabled</button>
              </div>
              <div class="kl-wcag-preview" id="demo-wcag-preview" data-swatch="pine">
                <span class="kl-wcag-cta">Donate with Gift Aid</span>
                <div class="kl-wcag-meter kl-meter-pass" id="demo-wcag-meter" role="status">AAA Pass — 9.21:1 against white</div>
              </div>
            </div>
          </div>

          <div class="kl-tabpanel" role="tabpanel" aria-labelledby="tab-locales" hidden="until-found">
            <div class="kl-panel-inner">
              <div>
                <h3>First-class UK charity localisation</h3>
                <p>Switch effortlessly between British English, Scottish Gaelic, and Welsh with automatic fallback resolution directly from Kist CMS.</p>
                <div class="kl-locale-row" role="group" aria-label="Preview UK languages">
                  <button type="button" class="kl-btn kl-btn-secondary kl-btn-sm" data-locale-pick="en-GB" aria-pressed="true">en-GB · English</button>
                  <button type="button" class="kl-btn kl-btn-secondary kl-btn-sm" data-locale-pick="gd" aria-pressed="false">gd · Gàidhlig</button>
                  <button type="button" class="kl-btn kl-btn-secondary kl-btn-sm" data-locale-pick="cy" aria-pressed="false">cy · Cymraeg</button>
                </div>
              </div>
              <div class="kl-locale-card" aria-live="polite">
                <h4 id="demo-locale-title">Community Pantry &amp; Advice</h4>
                <p id="demo-locale-body">Drop in every Tuesday and Friday for fresh groceries, hot drinks, and confidential support.</p>
                <span class="kl-btn kl-btn-primary kl-btn-sm" id="demo-locale-cta">View services</span>
              </div>
            </div>
          </div>

          <div class="kl-tabpanel" role="tabpanel" aria-labelledby="tab-publish" hidden="until-found">
            <div class="kl-panel-inner">
              <div>
                <h3>One click from edit to London edge</h3>
                <p>Edits in Kist Sites use short-lived HMAC-signed actor headers to write into Kist CMS, keeping revision history, RBAC, and publish webhooks intact.</p>
                <button type="button" class="kl-btn kl-btn-primary" id="demo-publish-btn">Simulate publish</button>
                <p id="demo-pipe-status" class="kl-home-badge" role="status">Ready to publish an update.</p>
              </div>
              <div>
                <div class="kl-pipeline" aria-label="Publishing pipeline">
                  <div class="kl-pipe-step" data-pipe-idx="0"><strong>1. Editor</strong><span>Kist Sites UI</span></div>
                  <div class="kl-pipe-step" data-pipe-idx="1"><strong>2. Signed</strong><span>30s HMAC actor</span></div>
                  <div class="kl-pipe-step" data-pipe-idx="2"><strong>3. Kist CMS</strong><span>Revision saved</span></div>
                  <div class="kl-pipe-step" data-pipe-idx="3"><strong>4. Webhook</strong><span>Cache purge</span></div>
                  <div class="kl-pipe-step" data-pipe-idx="4"><strong>5. Live</strong><span>europe-west2</span></div>
                </div>
                <div class="kl-pipe-progress" aria-hidden="true">
                  <div class="kl-pipe-bar" id="demo-pipe-bar"></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="kl-section" id="why-kist" aria-labelledby="why-heading">
      <div class="kl-container kl-reveal">
        <div class="kl-section-head">
          <h2 id="why-heading">Built at cost for UK charities, with zero lock-in</h2>
          <p>Run on Google Cloud in London (<code>europe-west2</code>) with clean architectural boundaries so you always own your content.</p>
        </div>

        <div class="kl-pillars">
          <article class="kl-pillar">
            <div class="kl-pillar-num">01</div>
            <h3>One login shared with Kist CMS</h3>
            <p>Sign in once using your existing Kist CMS account via a signed OAuth-style redirect with single-use tokens and CSRF state protection. Editors get content tools; admins also control design and custom domains.</p>
          </article>

          <article class="kl-pillar">
            <div class="kl-pillar-num">02</div>
            <h3>Accessible by construction</h3>
            <p>TipTap v2 rich text restricts headings to H2/H3, image uploads require alt text (or an explicit decorative flag), and brand colour pickers enforce WCAG 2.1 AA contrast ratios before saving.</p>
          </article>

          <article class="kl-pillar">
            <div class="kl-pillar-num">03</div>
            <h3>Clean graduation path</h3>
            <p>Because Kist Sites stores every page, event, policy, and image in Kist CMS, your charity can move to a bespoke frontend later without migrating a single record.</p>
          </article>
        </div>
      </div>
    </section>

    <section class="kl-cta-band" aria-labelledby="cta-heading">
      <div class="kl-container kl-cta-inner">
        <div>
          <h2 id="cta-heading">Ready to edit your charity website?</h2>
          <p>Sign in with your Kist CMS credentials to open the all-in-one editor, preview draft changes side-by-side, and publish straight to London.</p>
        </div>
        ${
          params.session.authenticated
            ? `<a class="kl-btn kl-btn-light kl-btn-lg" href="/_admin">Open Site Editor</a>`
            : `<a class="kl-btn kl-btn-light kl-btn-lg" href="/auth/login">Sign in with Kist CMS</a>`
        }
      </div>
    </section>
  </main>

  <footer class="kl-footer">
    <div class="kl-container kl-footer-inner">
      <span><strong>Kist Sites</strong> — Managed accessible hosting for UK charities (London, <code>europe-west2</code>).</span>
      <div class="kl-footer-links">
        <a href="${escapeHtml(safeCmsUrl)}" rel="noopener noreferrer">Kist CMS</a>
        <a href="/auth/login">Sign in</a>
        <a href="/_admin">Site Editor</a>
      </div>
    </div>
  </footer>

  <script nonce="${safeNonce}">${LANDING_JS}</script>
</body>
</html>`;
}

export function createLandingRoutes(deps: LandingRoutesDeps) {
  const router = new Hono<{ Variables: LandingVariables }>();

  router.get('/', async (c, next) => {
    if (!c.get('isControlPlane')) {
      return next();
    }

    let session: LandingSessionInfo = { authenticated: false };
    const rawToken = getCookie(c, ADMIN_SESSION_COOKIE_NAME);
    if (rawToken) {
      const found = await deps.authStore.findAdminSessionByTokenHash(hashOpaqueToken(rawToken));
      if (found) {
        session = {
          authenticated: true,
          email: found.email,
          role: found.role,
        };
      }
    }

    const authError = c.req.query('authError')?.trim();
    const html = renderLandingHtml({
      nonce: c.get('cspNonce'),
      session,
      kistCmsBaseUrl: deps.kistCmsBaseUrl,
      subdomainSuffix: deps.subdomainSuffix,
      authError,
    });

    c.header('Cache-Control', 'private, no-store');
    return c.html(html, 200);
  });

  // Control-plane companion favicons (tenant charity hosts fall through to public routes)
  router.get('/favicon.svg', (c, next) => {
    if (!c.get('isControlPlane')) return next();
    c.header('Content-Type', 'image/svg+xml; charset=utf-8');
    c.header('Cache-Control', 'public, max-age=3600');
    return c.body(KIST_SITES_FAVICON_SVG, 200);
  });

  router.get('/favicon.ico', (c, next) => {
    if (!c.get('isControlPlane')) return next();
    c.header('Content-Type', 'image/x-icon');
    c.header('Cache-Control', 'public, max-age=3600');
    return c.body(new Uint8Array(KIST_SITES_FAVICON_ICO), 200);
  });

  router.get('/favicon-32x32.png', (c, next) => {
    if (!c.get('isControlPlane')) return next();
    c.header('Content-Type', 'image/png');
    c.header('Cache-Control', 'public, max-age=3600');
    return c.body(new Uint8Array(KIST_SITES_FAVICON_PNG_32), 200);
  });

  router.get('/apple-touch-icon.png', (c, next) => {
    if (!c.get('isControlPlane')) return next();
    c.header('Content-Type', 'image/png');
    c.header('Cache-Control', 'public, max-age=3600');
    return c.body(new Uint8Array(KIST_SITES_APPLE_TOUCH_ICON_PNG), 200);
  });

  return router;
}
