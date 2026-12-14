// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The schedules lab's own control CSS (docs/internal/design/prototypes/schedules-lab/index.html:
 * the lab chrome tokens, .seg, the .app token sets, the .app focus rule, .sw, and the editor's
 * .fld, .hint, .inp, textarea.inp, .seg.ed-seg, .daychips and .dchip), copied verbatim and scoped
 * under `.lab-ref` so the control gallery can render the lab's controls next to the primitives.
 * The lab's `@container frame (max-width:640px)` phone rule is a media query here.
 */
export const LAB_REFERENCE_CSS = `
.lab-ref{--bg:#f5f6fa; --ink:#141a2e; --ink2:#5a6380; --line:#e1e5ee; --surface:#fff; --accent:#7c3aed; --accent-soft:rgba(124,58,237,.08); --sans:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; --mono:ui-monospace,SFMono-Regular,'JetBrains Mono',Menlo,Consolas,monospace;}
.lab-ref .seg{display:inline-flex;border:1px solid var(--line);border-radius:9px;padding:2px;gap:2px;flex-wrap:wrap}
.lab-ref .seg button{font:inherit;font-size:13px;border:0;background:transparent;color:var(--ink2);padding:6px 11px;border-radius:7px;cursor:pointer;min-height:32px}
.lab-ref .seg button:hover{color:var(--ink);background:var(--accent-soft)}
.lab-ref{
--fg:#0f172a; --fg2:#334155; --muted:#64748b; --faint:#94a3b8; --hair:#e2e8f0; --hair2:#cbd5e1; --hover:rgba(15,23,42,.05);
--glass:linear-gradient(to bottom right,rgba(255,255,255,.9),rgba(255,255,255,.75),rgba(255,255,255,.6));
--glass-bd:rgba(209,213,219,.8);
--glass-shadow:0 1px 2px rgb(15 23 42/.06),0 8px 24px -8px rgb(15 23 42/.14);
--canvas:linear-gradient(to bottom right,#f8fafc,#e7eefc 55%,#f8fafc);
--title:linear-gradient(90deg,#7c3aed,#4f46e5,#2563eb);
--violet:#7c3aed; --green:#059669; --red:#dc2626; --amber:#b45309; --blue:#2563eb; --orange:#ea580c; --slate:#475569; --fuchsia:#c026d3;
--chip:rgba(255,255,255,.75); --code-bg:#f8fafc;
--btn-core:#fff; --btn-fg:#0f172a;
color:var(--fg);background:var(--canvas);font-family:var(--sans);font-size:14px;line-height:1.5;
}
.lab-ref.dark{
--fg:#f1f5f9; --fg2:#cbd5e1; --muted:#94a3b8; --faint:#64748b; --hair:rgba(255,255,255,.08); --hair2:rgba(255,255,255,.14); --hover:rgba(255,255,255,.06);
--glass:linear-gradient(to bottom right,rgba(0,0,0,.1),rgba(0,0,0,.05),transparent);
--glass-bd:rgba(255,255,255,.1);
--glass-shadow:0 10px 15px -3px rgb(0 0 0/.25),0 4px 6px -4px rgb(0 0 0/.2);
--canvas:linear-gradient(to bottom right,#0b1020,#141a36 55%,#0b1020);
--title:linear-gradient(90deg,#a78bfa,#818cf8,#60a5fa);
--violet:#a78bfa; --green:#34d399; --red:#f87171; --amber:#fbbf24; --blue:#60a5fa; --orange:#fb923c; --slate:#cbd5e1; --fuchsia:#f0abfc;
--chip:rgba(255,255,255,.045); --code-bg:rgba(0,0,0,.25);
--btn-core:rgb(15 23 42/.8); --btn-fg:#fff;
color-scheme:dark;
--ink:#e9ecf5; --ink2:#98a1bb; --line:#232a42; --accent:#a78bfa; --accent-soft:rgba(167,139,250,.1);
}
.lab-ref :focus-visible{outline:2px solid var(--violet);outline-offset:2px;border-radius:6px}
.lab-ref .sw{display:inline-flex;align-items:center;gap:8px;font:inherit;font-size:13px;color:var(--fg2);background:transparent;border:0;padding:0 4px;min-height:36px;cursor:pointer}
.lab-ref .sw .trk{width:34px;height:20px;border-radius:999px;background:var(--hair2);position:relative;flex:none;transition:background-color .15s ease-out}
.lab-ref .sw .trk::after{content:'';position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:999px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s ease-out}
.lab-ref .sw[aria-checked="true"] .trk{background:#10b981}
.lab-ref .sw[aria-checked="true"] .trk::after{transform:translateX(14px)}
.lab-ref .fld{display:flex;flex-direction:column;gap:5px;min-width:0}
.lab-ref .fld>label,.lab-ref .fld>.lb{font-size:12px;font-weight:600;color:var(--fg2)}
.lab-ref .hint{font-size:12px;color:var(--muted)}
.lab-ref .inp{display:flex;align-items:center;gap:8px;height:36px;padding:0 11px;border:1px solid var(--hair2);border-radius:10px;background:var(--chip);color:var(--fg);font:inherit;font-size:13.5px;min-width:0}
.lab-ref .inp input{border:0;background:transparent;font:inherit;color:inherit;outline:none;width:100%;min-width:0}
.lab-ref .inp.sel{justify-content:space-between;cursor:pointer}
.lab-ref .inp.num{width:64px}
.lab-ref .inp.time{width:92px}
.lab-ref .inp.wide{width:100%}
.lab-ref textarea.inp{height:auto;min-height:72px;padding:8px 11px;font-family:var(--mono);font-size:12.5px;resize:vertical;width:100%}
.lab-ref .inline-t{font-size:13.5px;color:var(--fg2);align-self:center;padding-bottom:0}
.lab-ref .seg.ed-seg{border-color:var(--hair2);flex-wrap:wrap}
.lab-ref .seg.ed-seg button{color:var(--muted);font-size:13px}
.lab-ref .seg.ed-seg button[aria-pressed="true"]{background:var(--hover);color:var(--fg);font-weight:600}
.lab-ref .daychips{display:flex;gap:4px;flex-wrap:wrap}
.lab-ref .dchip{font:inherit;font-size:12.5px;font-weight:600;width:40px;height:32px;border-radius:8px;border:1px solid var(--hair2);background:var(--chip);color:var(--muted);cursor:pointer}
.lab-ref .dchip[aria-pressed="true"]{background:color-mix(in srgb,var(--violet) 14%,transparent);border-color:color-mix(in srgb,var(--violet) 45%,transparent);color:var(--violet)}
@media (max-width:640px){ .lab-ref .inp{height:44px} .lab-ref .dchip{width:44px;height:44px} }
`;
