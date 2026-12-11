/**
 * dsh-generative — browser half.
 *
 * Adds a "Generative" row right under Automation tasks (sidebar.panellist,
 * order 11) and a full-page studio in the `main` slot: pick a category and a
 * model, drop references, write a prompt, generate; results stream into a
 * gallery with live ComfyUI progress and one-click follow-ups (animate,
 * upscale, to 3D, remove background, use as reference).
 *
 * Plain React.createElement, no build step. Talks only to the host half's
 * /generative routes.
 */
window.__ModuleLoader__.load({
  id: "@nerve/dsh-generative",
  factory: function (require) {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    var React = require("react");
    var h = React.createElement;
    var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef,
      useMemo = React.useMemo, useCallback = React.useCallback;

    var PANEL_ID = "generative";
    var NS = "generative";
    var STORAGE_KEY = "dsh-generative:ui";

    // ── icons (24px stroke set) ──────────────────────────────────────────────
    var ICONS = {
      sparkles: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15zM5 2l.6 1.4L7 4l-1.4.6L5 6l-.6-1.4L3 4l1.4-.6L5 2z",
      image: "M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5zM8.5 10a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM21 15l-5-5L5 21",
      video: "M15 10l5-3v10l-5-3M3 7a2 2 0 012-2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7z",
      audio: "M9 18V5l12-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM21 16a3 3 0 11-6 0 3 3 0 016 0z",
      "3d": "M12 2l9 5v10l-9 5-9-5V7l9-5zM12 22V12M21 7l-9 5-9-5",
      upload: "M12 16V4M7 9l5-5 5 5M4 20h16",
      x: "M6 6l12 12M18 6L6 18",
      download: "M12 4v12M7 11l5 5 5-5M4 20h16",
      star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9L12 3z",
      trash: "M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3",
      refresh: "M20 11a8 8 0 10-2.3 5.7M20 4v7h-7",
      wand: "M15 4V2M15 10V8M11 6h2M17 6h2M4 20L14 10M18.5 2.5l3 3",
      film: "M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4",
      copy: "M9 9h11v11H9zM5 15H4V4h11v1",
      play: "M7 4l13 8-13 8V4z",
      dice: "M4 4h16v16H4zM8.5 8.5h.01M15.5 15.5h.01M15.5 8.5h.01M8.5 15.5h.01M12 12h.01",
      chat: "M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z",
      cutout: "M6 3v12a3 3 0 003 3h12M3 6h12a3 3 0 013 3v12",
      expand: "M4 14v6h6M20 10V4h-6M4 20l7-7M20 4l-7 7",
      ref: "M12 5v14M5 12h14",
      stop: "M6 6h12v12H6z",
      alert: "M12 8v5M12 16h.01M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
      cpu: "M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2M7 5h10a2 2 0 012 2v10a2 2 0 01-2 2H7a2 2 0 01-2-2V7a2 2 0 012-2zM9 9h6v6H9z",
    };

    function Icon(props) {
      var size = props.size || 16;
      return h("svg", {
        width: size, height: size, viewBox: "0 0 24 24", fill: props.fill ? "currentColor" : "none",
        stroke: "currentColor", strokeWidth: props.stroke || 1.8, strokeLinecap: "round", strokeLinejoin: "round",
        className: props.className, "aria-hidden": "true",
      }, h("path", { d: ICONS[props.name] || ICONS.sparkles }));
    }

    function SidebarIcon(props) {
      return h(Icon, { name: "sparkles", size: props.size || 16 });
    }

    // ── helpers ──────────────────────────────────────────────────────────────
    function fileUrl(path, download) {
      return "/generative/file?path=" + encodeURIComponent(path) + (download ? "&download=1" : "");
    }

    function api(path, body) {
      var init = body === undefined ? {} : {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      };
      return fetch("/generative/api/" + path, init).then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
          return data;
        });
      });
    }

    function uploadFile(file) {
      return fetch("/generative/api/upload?name=" + encodeURIComponent(file.name || "paste.png"), {
        method: "POST", headers: { "content-type": "application/octet-stream" }, body: file,
      }).then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) throw new Error(data.error || "upload failed");
          return data;
        });
      });
    }

    function loadUi() {
      try { return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}") || {}; } catch (e) { return {}; }
    }
    function saveUi(value) {
      try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch (e) { /* storage off */ }
    }

    var ACTIVE = { submitting: 1, queued: 1, running: 1 };
    var KIND_RANK = { video: 0, image: 1, audio: 2, model: 3, file: 4 };

    function primaryOutput(job) {
      var outs = (job.outputs || []).slice();
      outs.sort(function (a, b) { return (KIND_RANK[a.kind] || 9) - (KIND_RANK[b.kind] || 9); });
      return outs[0] || null;
    }
    function firstOfKind(job, kind) {
      return (job.outputs || []).find(function (o) { return o.kind === kind; }) || null;
    }
    function kindOfPath(path) {
      var ext = (path.split(".").pop() || "").toLowerCase();
      if (["png", "jpg", "jpeg", "webp", "gif"].indexOf(ext) !== -1) return "image";
      if (["mp4", "webm", "mov", "mkv"].indexOf(ext) !== -1) return "video";
      if (["mp3", "wav", "flac", "ogg", "opus", "m4a"].indexOf(ext) !== -1) return "audio";
      return "file";
    }
    function fmtSecs(s) {
      s = Math.max(0, Math.round(s));
      if (s < 60) return s + "s";
      return Math.floor(s / 60) + "m " + String(s % 60).padStart(2, "0") + "s";
    }
    function fmtAgo(ms) {
      var s = (Date.now() - ms) / 1000;
      if (s < 60) return "just now";
      if (s < 3600) return Math.floor(s / 60) + " min ago";
      if (s < 86400) return Math.floor(s / 3600) + " h ago";
      return new Date(ms).toLocaleDateString();
    }
    function defaultsFor(tool) {
      var out = {};
      (tool.fields || []).forEach(function (f) { out[f.key] = f.default; });
      return out;
    }
    function aspectBox(a) {
      var p = String(a).split(":"), w = Number(p[0]), hh = Number(p[1]);
      var s = 14 / Math.max(w, hh);
      return { width: Math.max(5, w * s) + "px", height: Math.max(5, hh * s) + "px" };
    }
    function cx() {
      return Array.prototype.filter.call(arguments, Boolean).join(" ");
    }

    // ── fields ───────────────────────────────────────────────────────────────
    function Field(props) {
      var f = props.field, value = props.value, set = props.onChange;
      var control;
      if (f.type === "aspect") {
        control = h("div", { className: "gx-aspects" }, f.options.map(function (a) {
          return h("button", {
            key: a, type: "button", className: cx("gx-aspect", value === a && "is-on"), onClick: function () { set(a); }, title: a,
          }, h("span", { className: "gx-aspect-box", style: aspectBox(a) }), h("span", null, a));
        }));
      } else if (f.type === "segment") {
        control = h("div", { className: "gx-seg" }, f.options.map(function (o) {
          return h("button", {
            key: String(o[0]), type: "button", className: cx(String(value) === String(o[0]) && "is-on"), onClick: function () { set(o[0]); },
          }, o[1]);
        }));
      } else if (f.type === "select") {
        control = h("div", { className: "gx-select" },
          h("select", { value: value == null ? "" : value, onChange: function (e) { set(e.target.value); } },
            f.options.map(function (o) { return h("option", { key: o[0], value: o[0] }, o[1]); })));
      } else if (f.type === "slider") {
        control = h("div", { className: "gx-slider" },
          h("input", {
            type: "range", min: f.min, max: f.max, step: f.step, value: value,
            onChange: function (e) { set(Number(e.target.value)); },
            style: { "--gx-fill": ((Number(value) - f.min) / (f.max - f.min) * 100) + "%" },
          }),
          h("span", { className: "gx-slider-val" }, (f.step < 1 ? Number(value).toFixed(2) : value) + (f.unit || "")));
      } else if (f.type === "textarea") {
        control = h("textarea", {
          className: "gx-textarea gx-lyrics", rows: 6, value: value || "", placeholder: f.placeholder,
          onChange: function (e) { set(e.target.value); },
        });
      } else if (f.type === "seed") {
        control = h("div", { className: "gx-seed" },
          h("input", {
            type: "number", placeholder: "Random", value: value == null ? "" : value,
            onChange: function (e) { set(e.target.value === "" ? null : Number(e.target.value)); },
          }),
          h("button", {
            type: "button", className: "gx-icon-btn", title: value == null ? "Lock a seed" : "Back to random",
            onClick: function () { set(value == null ? Math.floor(Math.random() * 1e9) : null); },
          }, h(Icon, { name: value == null ? "dice" : "x", size: 15 })));
      }
      return h("div", { className: cx("gx-field", "gx-field-" + f.type) },
        h("label", { className: "gx-label" }, f.label), control);
    }

    // ── reference slots ──────────────────────────────────────────────────────
    function RefSlots(props) {
      var spec = props.spec, refs = props.refs;
      var inputRef = useRef(null);
      var _d = useState(false), drag = _d[0], setDrag = _d[1];
      if (!spec || !spec.max) return null;
      var full = refs.length >= spec.max;
      function onDrop(e) {
        e.preventDefault();
        setDrag(false);
        var path = e.dataTransfer.getData("application/x-generative-path");
        if (path) return props.onAddPath(path);
        props.onFiles(Array.prototype.slice.call(e.dataTransfer.files || []));
      }
      var accept = spec.accept === "video" ? "video/*" : spec.accept === "audio" ? "audio/*,video/*" : "image/*";
      return h("div", { className: "gx-refs" },
        h("div", { className: "gx-label" }, spec.label,
          h("span", { className: "gx-dim" }, spec.min ? " · required" : " · optional", spec.max > 1 ? " · up to " + spec.max : "")),
        h("div", { className: "gx-ref-row" },
          refs.map(function (r, i) {
            return h("div", { key: r.path, className: "gx-ref" },
              r.kind === "video"
                ? h("video", { src: fileUrl(r.path), muted: true, playsInline: true, preload: "metadata" })
                : r.kind === "audio"
                  ? h("button", { type: "button", className: "gx-ref-audio", title: "Play " + (r.name || "sample"), onClick: function (e) { var a = e.currentTarget.querySelector("audio"); if (a) a.paused ? a.play() : a.pause(); } },
                      h(Icon, { name: "audio", size: 22 }), h("audio", { src: fileUrl(r.path), preload: "none" }))
                  : h("img", { src: fileUrl(r.path), alt: "" }),
              h("span", { className: "gx-ref-n" }, i + 1),
              h("button", { type: "button", className: "gx-ref-x", title: "Remove", onClick: function () { props.onRemove(i); } },
                h(Icon, { name: "x", size: 12, stroke: 2.4 })));
          }),
          full ? null : h("button", {
            type: "button",
            className: cx("gx-ref-drop", drag && "is-drag", refs.length === 0 && "is-wide"),
            onClick: function () { inputRef.current && inputRef.current.click(); },
            onDragOver: function (e) { e.preventDefault(); setDrag(true); },
            onDragLeave: function () { setDrag(false); },
            onDrop: onDrop,
          },
            h(Icon, { name: props.uploading ? "refresh" : "upload", size: 18, className: props.uploading ? "gx-spin" : "" }),
            refs.length === 0 ? h("span", null, "Drop, paste or ", h("u", null, "browse"), spec.accept === "video" ? " a video" : spec.accept === "audio" ? " a voice sample (audio or video)" : " an image",
              h("br"), h("span", { className: "gx-dim" }, "or drag a result from the gallery")) : null),
          h("input", {
            ref: inputRef, type: "file", accept: accept, multiple: spec.max > 1, hidden: true,
            onChange: function (e) { props.onFiles(Array.prototype.slice.call(e.target.files || [])); e.target.value = ""; },
          })));
    }

    // ── gallery card ─────────────────────────────────────────────────────────
    function Progress(props) {
      var job = props.job, now = props.now;
      var elapsed = job.startedAt ? (now - job.startedAt) / 1000 : 0;
      var frac = null, label;
      if (job.status === "submitting") label = "Uploading…";
      else if (job.status === "queued") label = job.queuePos ? "In queue · #" + job.queuePos : "Queued";
      else {
        var stage = job.stage || "Starting";
        if (job.progress && job.progress.max) {
          frac = job.progress.value / job.progress.max;
          label = stage + " · " + job.progress.value + "/" + job.progress.max;
        } else label = stage;
      }
      var overall = job.status === "running" && job.eta ? Math.min(0.97, elapsed / job.eta) : null;
      return h("div", { className: "gx-progress" },
        h("div", { className: "gx-progress-glow" }),
        h("div", { className: "gx-progress-body" },
          h("div", { className: "gx-progress-ring" }, h(Icon, { name: "sparkles", size: 22 })),
          h("div", { className: "gx-progress-label" }, label),
          h("div", { className: "gx-progress-time" },
            job.status === "running" ? fmtSecs(elapsed) + (job.eta ? " · ~" + fmtSecs(Math.max(0, job.eta - elapsed)) + " left" : "") : ""),
          h("div", { className: "gx-bar" },
            h("div", { className: cx("gx-bar-fill", overall == null && frac == null && "is-indet"), style: { width: ((frac != null ? frac : overall || 0) * 100) + "%" } })),
          frac != null && overall != null ? h("div", { className: "gx-bar gx-bar-thin" }, h("div", { className: "gx-bar-fill", style: { width: overall * 100 + "%" } })) : null));
    }

    function Media(props) {
      var out = props.out, job = props.job;
      if (!out) return h("div", { className: "gx-media-empty" }, h(Icon, { name: "alert", size: 20 }));
      if (out.kind === "image") return h("img", { src: fileUrl(out.path), alt: job.prompt, loading: "lazy", draggable: false });
      if (out.kind === "video") {
        return h("video", {
          src: fileUrl(out.path), muted: true, loop: true, playsInline: true, preload: "metadata",
          onMouseEnter: function (e) { e.currentTarget.play().catch(function () {}); },
          onMouseLeave: function (e) { e.currentTarget.pause(); },
        });
      }
      if (out.kind === "audio") {
        var hue = (job.id.charCodeAt(0) * 7 + job.id.charCodeAt(1) * 13) % 360;
        return h("div", { className: "gx-audio", style: { "--gx-hue": hue } },
          h("div", { className: "gx-wave" }, Array.from({ length: 28 }, function (_, i) {
            var v = 0.25 + 0.75 * Math.abs(Math.sin((i + 1) * (hue % 7 + 3) * 0.37));
            return h("span", { key: i, style: { height: Math.round(v * 100) + "%" } });
          })),
          h("audio", { src: fileUrl(out.path), controls: true, preload: "none", onClick: function (e) { e.stopPropagation(); } }));
      }
      return h("div", { className: "gx-media-empty" }, h(Icon, { name: "3d", size: 34 }), h("span", null, out.name));
    }

    function Card(props) {
      var job = props.job, act = props.act;
      var active = !!ACTIVE[job.status];
      var out = primaryOutput(job);
      var draggablePath = out && (out.kind === "image" || out.kind === "video" || out.kind === "audio") ? out.path : null;
      return h("div", {
        className: cx("gx-card", "gx-card-" + job.cat, active && "is-active", job.status === "error" && "is-error"),
        draggable: !!draggablePath,
        onDragStart: function (e) {
          if (!draggablePath) return;
          e.dataTransfer.setData("application/x-generative-path", draggablePath);
          e.dataTransfer.effectAllowed = "copy";
        },
      },
        h("div", { className: "gx-card-media", onClick: function () { if (!active) act("open", job); } },
          active ? h(Progress, { job: job, now: props.now })
            : job.status === "done" ? h(Media, { out: out, job: job })
            : h("div", { className: "gx-card-fail" }, h(Icon, { name: job.status === "cancelled" ? "stop" : "alert", size: 20 }),
              h("span", null, job.error || job.status)),
          job.status === "done" && (job.outputs || []).length > 1 ? h("span", { className: "gx-count" }, (job.outputs || []).length + " files") : null,
          h("span", { className: "gx-chip-tool" }, job.label),
          job.favorite ? h("span", { className: "gx-fav-dot" }, h(Icon, { name: "star", size: 12, fill: true })) : null),
        h("div", { className: "gx-card-foot" },
          h("div", { className: "gx-card-prompt", title: job.prompt }, job.prompt || h("span", { className: "gx-dim" }, job.label)),
          h("div", { className: "gx-card-actions" },
            active
              ? h("button", { className: "gx-icon-btn", title: "Cancel", onClick: function () { act("cancel", job); } }, h(Icon, { name: "stop", size: 14 }))
              : [
                h("button", { key: "r", className: "gx-icon-btn", title: "Reuse settings", onClick: function () { act("reuse", job); } }, h(Icon, { name: "refresh", size: 14 })),
                job.status === "done" ? h("button", { key: "f", className: cx("gx-icon-btn", job.favorite && "is-fav"), title: "Favorite", onClick: function () { act("favorite", job); } }, h(Icon, { name: "star", size: 14, fill: job.favorite })) : null,
                job.status === "done" && out ? h("a", { key: "d", className: "gx-icon-btn", title: "Download", href: fileUrl(out.path, true) }, h(Icon, { name: "download", size: 14 })) : null,
                h("button", { key: "x", className: "gx-icon-btn", title: "Delete", onClick: function () { act("delete", job); } }, h(Icon, { name: "trash", size: 14 })),
              ])));
    }

    // ── viewer ───────────────────────────────────────────────────────────────
    function Viewer(props) {
      var job = props.job, act = props.act;
      var _s = useState(0), sel = _s[0], setSel = _s[1];
      var outs = (job.outputs || []).slice().sort(function (a, b) { return (KIND_RANK[a.kind] || 9) - (KIND_RANK[b.kind] || 9); });
      var out = outs[sel] || outs[0];
      useEffect(function () {
        function onKey(e) { if (e.key === "Escape") props.onClose(); }
        window.addEventListener("keydown", onKey);
        return function () { window.removeEventListener("keydown", onKey); };
      }, []);
      var img = firstOfKind(job, "image"), vid = firstOfKind(job, "video");
      var follow = [];
      if (img) {
        follow.push(["Animate", "film", function () { act("follow", job, "h3-i2v", img.path); }]);
        follow.push(["Characters → video", "video", function () { act("follow", job, "h3-r2v", img.path); }]);
        follow.push(["Edit with Qwen", "wand", function () { act("follow", job, "qwen-image", img.path); }]);
        follow.push(["Upscale", "expand", function () { act("follow", job, "upscale-image", img.path, true); }]);
        follow.push(["Remove BG", "cutout", function () { act("follow", job, "rmbg", img.path, true); }]);
        follow.push(["To 3D", "3d", function () { act("follow", job, "image-3d", img.path, true); }]);
      }
      if (vid && job.cat === "video") follow.push(["Upscale video", "expand", function () { act("follow", job, "upscale-video", vid.path, true); }]);
      var params = Object.keys(job.params || {}).filter(function (k) { return job.params[k] !== "" && job.params[k] != null && k !== "lyrics"; });
      return h("div", { className: "gx-viewer", onClick: props.onClose },
        h("div", { className: "gx-viewer-box", onClick: function (e) { e.stopPropagation(); } },
          h("div", { className: "gx-viewer-stage" },
            !out ? null
              : out.kind === "image" ? h("img", { src: fileUrl(out.path), alt: job.prompt })
              : out.kind === "video" ? h("video", { src: fileUrl(out.path), controls: true, autoPlay: true, loop: true, playsInline: true })
              : out.kind === "audio" ? h("div", { className: "gx-viewer-audio" }, h(Icon, { name: "audio", size: 48 }), h("audio", { src: fileUrl(out.path), controls: true, autoPlay: true }))
              : h("div", { className: "gx-viewer-file" }, h(Icon, { name: "3d", size: 56 }), h("div", null, out.name),
                h("a", { className: "gx-btn", href: fileUrl(out.path, true) }, h(Icon, { name: "download", size: 15 }), "Download")),
            h("button", { className: "gx-viewer-close", onClick: props.onClose, title: "Close (Esc)" }, h(Icon, { name: "x", size: 18 }))),
          h("aside", { className: "gx-viewer-side" },
            h("div", { className: "gx-viewer-tool" }, h(Icon, { name: job.cat, size: 15 }), job.label,
              h("span", { className: "gx-dim" }, " · ", fmtAgo(job.createdAt),
                job.finishedAt && job.startedAt ? " · took " + fmtSecs((job.finishedAt - job.startedAt) / 1000) : "")),
            job.prompt ? h("div", { className: "gx-viewer-prompt" }, job.prompt) : null,
            job.params && job.params.lyrics ? h("pre", { className: "gx-viewer-lyrics" }, job.params.lyrics) : null,
            h("div", { className: "gx-viewer-params" }, params.map(function (k) {
              return h("span", { key: k, className: "gx-pill" }, h("b", null, k), " ", String(job.params[k]));
            })),
            outs.length > 1 ? h("div", { className: "gx-viewer-files" },
              h("div", { className: "gx-label" }, "Files"),
              outs.map(function (o, i) {
                return h("div", { key: o.path, className: cx("gx-file", i === sel && "is-on") },
                  h("button", { className: "gx-file-main", onClick: function () { setSel(i); } }, h(Icon, { name: o.kind === "model" ? "3d" : o.kind, size: 14 }), h("span", null, o.name)),
                  h("a", { className: "gx-icon-btn", href: fileUrl(o.path, true), title: "Download" }, h(Icon, { name: "download", size: 13 })));
              })) : null,
            follow.length ? h("div", { className: "gx-viewer-follow" },
              h("div", { className: "gx-label" }, "Continue with"),
              h("div", { className: "gx-follow-grid" }, follow.map(function (f) {
                return h("button", { key: f[0], className: "gx-follow", onClick: f[2] }, h(Icon, { name: f[1], size: 15 }), f[0]);
              }))) : null,
            h("div", { className: "gx-viewer-actions" },
              h("button", { className: "gx-btn", onClick: function () { act("reuse", job); props.onClose(); } }, h(Icon, { name: "refresh", size: 15 }), "Reuse"),
              out ? h("button", { className: "gx-btn", onClick: function () { act("copy", job, out.path); } }, h(Icon, { name: "copy", size: 15 }), "Copy path") : null,
              out ? h("button", { className: "gx-btn", onClick: function () { act("chat", job, out.path); } }, h(Icon, { name: "chat", size: 15 }), "Use in chat") : null,
              out ? h("a", { className: "gx-btn", href: fileUrl(out.path, true) }, h(Icon, { name: "download", size: 15 }), "Download") : null,
              h("button", { className: cx("gx-btn", job.favorite && "is-fav"), onClick: function () { act("favorite", job); } }, h(Icon, { name: "star", size: 15, fill: job.favorite }), job.favorite ? "Saved" : "Favorite"),
              h("button", { className: "gx-btn gx-btn-danger", onClick: function () { act("delete", job); props.onClose(); } }, h(Icon, { name: "trash", size: 15 }), "Delete")))));
    }

    // ── page ─────────────────────────────────────────────────────────────────
    function GenerativePage(props) {
      var saved = useMemo(loadUi, []);
      var _c = useState(null), catalog = _c[0], setCatalog = _c[1];
      var _cat = useState(saved.cat || "image"), cat = _cat[0], setCat = _cat[1];
      var _tid = useState(saved.toolByCat || {}), toolByCat = _tid[0], setToolByCat = _tid[1];
      var _p = useState(saved.params || {}), paramsByTool = _p[0], setParamsByTool = _p[1];
      var _pr = useState(saved.prompt || ""), prompt = _pr[0], setPrompt = _pr[1];
      var _r = useState([]), refs = _r[0], setRefs = _r[1];
      var _j = useState([]), jobs = _j[0], setJobs = _j[1];
      var _st = useState(null), status = _st[0], setStatus = _st[1];
      var _f = useState("all"), filter = _f[0], setFilter = _f[1];
      var _q = useState(""), query = _q[0], setQuery = _q[1];
      var _v = useState(null), viewerId = _v[0], setViewerId = _v[1];
      var _t = useState(null), toast = _t[0], setToast = _t[1];
      var _b = useState(false), busy = _b[0], setBusy = _b[1];
      var _u = useState(false), uploading = _u[0], setUploading = _u[1];
      var _e = useState(false), enhancing = _e[0], setEnhancing = _e[1];
      var _lm = useState(null), llmModels = _lm[0], setLlmModels = _lm[1];
      var _mo = useState(saved.llmModel || ""), llmModel = _mo[0], setLlmModel = _mo[1];
      var modelList = llmModels && Array.isArray(llmModels.models) ? llmModels.models : [];
      var _n = useState(Date.now()), now = _n[0], setNow = _n[1];
      var _err = useState(null), loadErr = _err[0], setLoadErr = _err[1];
      var promptRef = useRef(null);
      var toastTimer = useRef(null);

      function notify(text, kind) {
        clearTimeout(toastTimer.current);
        setToast({ text: text, kind: kind || "info" });
        toastTimer.current = setTimeout(function () { setToast(null); }, kind === "error" ? 7000 : 3200);
      }

      useEffect(function () {
        api("catalog").then(setCatalog).catch(function (e) { setLoadErr(String(e.message || e)); });
        api("models").then(setLlmModels).catch(function () { setLlmModels({ models: [] }); });
      }, []);

      var tools = catalog ? catalog.tools : [];
      var catTools = tools.filter(function (t) { return t.cat === cat; });
      var tool = catTools.find(function (t) { return t.id === toolByCat[cat]; }) || catTools[0] || null;
      var params = tool ? Object.assign(defaultsFor(tool), paramsByTool[tool.id] || {}) : {};

      useEffect(function () {
        saveUi({ cat: cat, toolByCat: toolByCat, params: paramsByTool, prompt: prompt, llmModel: llmModel });
      }, [cat, toolByCat, paramsByTool, prompt, llmModel]);

      // Poll jobs fast while something runs, slowly otherwise.
      var anyActive = jobs.some(function (j) { return ACTIVE[j.status]; });
      useEffect(function () {
        var alive = true;
        function tick() {
          api("jobs").then(function (d) { if (alive) setJobs(d.jobs || []); }).catch(function () {});
        }
        tick();
        var id = setInterval(tick, anyActive ? 1200 : 6000);
        return function () { alive = false; clearInterval(id); };
      }, [anyActive]);
      useEffect(function () {
        var alive = true;
        function tick() { api("status").then(function (d) { if (alive) setStatus(d); }).catch(function () { if (alive) setStatus({ online: false }); }); }
        tick();
        var id = setInterval(tick, anyActive ? 4000 : 10000);
        return function () { alive = false; clearInterval(id); };
      }, [anyActive]);
      useEffect(function () {
        if (!anyActive) return;
        var id = setInterval(function () { setNow(Date.now()); }, 1000);
        return function () { clearInterval(id); };
      }, [anyActive]);

      // Trim refs when switching to a tool that takes fewer.
      useEffect(function () {
        if (!tool) return;
        var max = (tool.refs && tool.refs.max) || 0;
        var accept = tool.refs && tool.refs.accept;
        var wants = accept === "video" ? ["video"] : accept === "audio" ? ["audio", "video"] : ["image"];
        setRefs(function (cur) {
          var next = cur.filter(function (r) { return wants.indexOf(r.kind) !== -1; }).slice(0, max);
          return next.length === cur.length ? cur : next;
        });
      }, [tool && tool.id]);

      function pickTool(id) {
        var next = Object.assign({}, toolByCat);
        next[cat] = id;
        setToolByCat(next);
      }
      function setParam(key, value) {
        var next = Object.assign({}, paramsByTool);
        next[tool.id] = Object.assign({}, params);
        next[tool.id][key] = value;
        setParamsByTool(next);
      }

      function addFiles(files) {
        if (!tool || !files.length) return;
        var max = (tool.refs && tool.refs.max) || 0;
        var room = max - refs.length;
        if (room <= 0) return notify(max ? "This model takes " + max + " reference" + (max > 1 ? "s" : "") : "This model takes no references", "error");
        setUploading(true);
        var picked = files.slice(0, room);
        Promise.all(picked.map(uploadFile)).then(function (results) {
          setRefs(function (cur) { return cur.concat(results.map(function (r, i) { return { path: r.path, kind: r.kind, name: picked[i].name || "" }; })).slice(0, max); });
        }).catch(function (e) { notify(String(e.message || e), "error"); })
          .finally(function () { setUploading(false); });
      }
      function addPath(path) {
        var max = (tool && tool.refs && tool.refs.max) || 0;
        if (refs.length >= max) return notify(max ? "References are full" : "This model takes no references", "error");
        if (refs.some(function (r) { return r.path === path; })) return;
        setRefs(refs.concat([{ path: path, kind: kindOfPath(path) }]));
      }

      var refsOk = !tool || refs.length >= ((tool.refs && tool.refs.min) || 0);
      var promptOk = !tool || tool.noPrompt || prompt.trim() !== "";
      var canGo = !!tool && refsOk && promptOk && !busy && !uploading;

      function generate() {
        if (!canGo) {
          if (!refsOk) notify(tool.refs.label + " needed", "error");
          else if (!promptOk && promptRef.current) promptRef.current.focus();
          return;
        }
        setBusy(true);
        api("run", { tool: tool.id, prompt: tool.noPrompt ? "" : prompt, params: params, refs: refs.map(function (r) { return r.path; }) })
          .then(function (d) {
            setJobs(function (cur) {
              var ids = {};
              d.jobs.forEach(function (j) { ids[j.id] = 1; });
              return d.jobs.concat(cur.filter(function (j) { return !ids[j.id]; }));
            });
            var failed = d.jobs.find(function (j) { return j.status === "error"; });
            if (failed) notify(failed.error, "error");
            setFilter("all");
          })
          .catch(function (e) { notify(String(e.message || e), "error"); })
          .finally(function () { setBusy(false); });
      }

      function enhance() {
        if (!tool || prompt.trim() === "" || enhancing) return;
        setEnhancing(true);
        api("enhance", { tool: tool.id, prompt: prompt, params: params, llmModel: llmModel, refs: refs.map(function (r) { return { path: r.path, name: r.name || "" }; }) })
          .then(function (d) {
            setPrompt(d.prompt);
            if (d.params) {
              var next = Object.assign({}, paramsByTool);
              next[tool.id] = Object.assign({}, params, d.params);
              setParamsByTool(next);
            }
          })
          .catch(function (e) { notify(String(e.message || e), "error"); })
          .finally(function () { setEnhancing(false); });
      }

      function act(kind, job, a, b, c) {
        if (kind === "open") return setViewerId(job.id);
        if (kind === "cancel" || kind === "delete" || kind === "favorite") {
          if (kind === "favorite") setJobs(jobs.map(function (j) { return j.id === job.id ? Object.assign({}, j, { favorite: !j.favorite }) : j; }));
          if (kind === "delete") setJobs(jobs.filter(function (j) { return j.id !== job.id; }));
          return api(kind, { id: job.id }).catch(function (e) { notify(String(e.message || e), "error"); });
        }
        if (kind === "reuse") {
          var t = tools.find(function (x) { return x.id === job.tool; });
          if (!t) return;
          setCat(t.cat);
          var tb = Object.assign({}, toolByCat); tb[t.cat] = t.id; setToolByCat(tb);
          var np = Object.assign({}, paramsByTool); np[t.id] = Object.assign({}, job.params, { seed: null }); setParamsByTool(np);
          setPrompt(job.prompt || "");
          setRefs((job.refs || []).map(function (p) { return { path: p, kind: kindOfPath(p) }; }));
          return notify("Settings loaded. The seed is random again.");
        }
        if (kind === "follow") {
          var target = tools.find(function (x) { return x.id === a; });
          if (!target) return;
          setViewerId(null);
          setCat(target.cat);
          var tb2 = Object.assign({}, toolByCat); tb2[target.cat] = target.id; setToolByCat(tb2);
          setRefs([{ path: b, kind: kindOfPath(b) }]);
          if (!c && target.cat === "video" && job.cat === "image") setPrompt(job.prompt || "");
          if (promptRef.current && !target.noPrompt) setTimeout(function () { promptRef.current && promptRef.current.focus(); }, 50);
          return notify(target.label + " · reference loaded");
        }
        if (kind === "copy" || kind === "chat") {
          var done = function () {
            if (kind === "chat") {
              notify("Path copied. Paste it into the new chat.");
              setViewerId(null);
              props.onNewChat && props.onNewChat();
            } else notify("Path copied");
          };
          if (navigator.clipboard) navigator.clipboard.writeText(a).then(done, function () { notify(a); });
          else notify(a);
        }
      }

      var shown = jobs.filter(function (j) {
        if (filter === "fav" && !j.favorite) return false;
        if (filter !== "all" && filter !== "fav" && j.cat !== filter) return false;
        if (query && (j.prompt + " " + j.label).toLowerCase().indexOf(query.toLowerCase()) === -1) return false;
        return true;
      });
      var viewerJob = viewerId ? jobs.find(function (j) { return j.id === viewerId; }) : null;
      var activeCount = jobs.filter(function (j) { return ACTIVE[j.status]; }).length;

      function onPromptKey(e) {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); generate(); }
      }
      function onPaste(e) {
        var files = Array.prototype.slice.call((e.clipboardData && e.clipboardData.files) || []);
        if (files.length && tool && tool.refs && tool.refs.max) { e.preventDefault(); addFiles(files); }
      }

      var statusPill = !status ? h("span", { className: "gx-status" }, h("i", { className: "gx-dot" }), "Connecting…")
        : !status.online ? h("span", { className: "gx-status is-off", title: "ComfyUI at " + (status.comfy || "?") + " is not answering" }, h("i", { className: "gx-dot" }), "ComfyUI offline")
        : h("span", { className: cx("gx-status", (status.running || status.pending) && "is-busy"), title: status.gpu ? status.gpu.name : "" },
          h("i", { className: "gx-dot" }),
          status.running || status.pending ? "GPU busy · " + (status.running + status.pending) + " in queue" : "GPU ready",
          status.gpu && status.gpu.vramTotal ? h("span", { className: "gx-dim" }, " · " + Math.round((status.gpu.vramTotal - status.gpu.vramFree) / 1073741824 * 10) / 10 + "/" + Math.round(status.gpu.vramTotal / 1073741824) + " GB") : null);

      if (loadErr) return h("div", { className: "gx-root gx-center" }, h(Icon, { name: "alert", size: 28 }), h("p", null, "Generative couldn't load: ", loadErr));
      if (!catalog) return h("div", { className: "gx-root gx-center" }, h(Icon, { name: "sparkles", size: 28, className: "gx-pulse" }));

      return h("div", { className: "gx-root" },
        h("header", { className: "gx-top" },
          h("div", { className: "gx-brand" }, h("span", { className: "gx-brand-mark" }, h(Icon, { name: "sparkles", size: 16 })), "Generative"),
          h("nav", { className: "gx-cats" }, catalog.categories.map(function (c) {
            return h("button", { key: c.id, className: cx("gx-cat", cat === c.id && "is-on"), onClick: function () { setCat(c.id); } },
              h(Icon, { name: c.id, size: 15 }), c.label);
          })),
          statusPill),
        h("div", { className: "gx-body" },
          h("section", { className: "gx-compose" },
            h("div", { className: "gx-tools" }, catTools.map(function (t) {
              return h("button", { key: t.id, className: cx("gx-tool", tool && tool.id === t.id && "is-on"), onClick: function () { pickTool(t.id); } },
                h("div", { className: "gx-tool-top" }, h("span", { className: "gx-tool-name" }, t.label), t.badge ? h("span", { className: "gx-badge" }, t.badge) : null),
                h("div", { className: "gx-tool-blurb" }, t.blurb));
            })),
            tool ? h("div", { className: "gx-form" },
              h(RefSlots, {
                spec: tool.refs, refs: refs, uploading: uploading, onFiles: addFiles, onAddPath: addPath,
                onRemove: function (i) { setRefs(refs.filter(function (_, k) { return k !== i; })); },
              }),
              tool.noPrompt ? null : h("div", { className: "gx-prompt" },
                h("div", { className: "gx-prompt-head" },
                  h("span", { className: "gx-label" }, tool.promptLabel || "Prompt"),
                  h("div", { className: "gx-prompt-tools" },
                    modelList.length > 0 ? h("select", {
                      className: "gx-model", value: modelList.indexOf(llmModel) === -1 ? "" : llmModel, title: "Model the Enhance button uses",
                      onChange: function (e) { setLlmModel(e.target.value); },
                    }, [h("option", { key: "", value: "" }, llmModels.model ? "Default (" + llmModels.model + ")" : "Default")].concat(modelList.map(function (m) {
                      return h("option", { key: m, value: m }, m);
                    }))) : null,
                  h("button", {
                    type: "button", className: cx("gx-enhance", enhancing && "is-busy"), disabled: prompt.trim() === "" || enhancing,
                    onClick: enhance, title: "Rewrite in the format this model reads (looks at your references too)",
                  }, h(Icon, { name: "wand", size: 13, className: enhancing ? "gx-spin" : "" }), enhancing ? "Enhancing…" : "Enhance"))),
                h("textarea", {
                  ref: promptRef, className: "gx-textarea", rows: tool.cat === "audio" && (tool.id === "kokoro" || tool.id === "drama3") ? 7 : 5,
                  value: prompt, placeholder: tool.placeholder, onChange: function (e) { setPrompt(e.target.value); },
                  onKeyDown: onPromptKey, onPaste: onPaste,
                }),
                h("div", { className: "gx-prompt-foot" }, h("span", { className: "gx-dim" }, prompt.length + " chars"), h("span", { className: "gx-dim" }, "Ctrl ↵ to generate"))),
              h("div", { className: "gx-fields" }, (tool.fields || []).map(function (f) {
                return h(Field, { key: f.key, field: f, value: params[f.key], onChange: function (v) { setParam(f.key, v); } });
              })),
              h("div", { className: "gx-go-wrap" }, h("button", { className: cx("gx-go", !canGo && "is-off"), onClick: generate, disabled: busy, title: !refsOk ? tool.refs.label + " needed" : !promptOk ? "Write a prompt first" : "" },
                h(Icon, { name: busy ? "refresh" : "sparkles", size: 18, className: busy ? "gx-spin" : "" }),
                h("span", null, busy ? "Sending…" : "Generate" + (Number(params.count) > 1 ? " ×" + params.count : "")),
                tool.eta ? h("span", { className: "gx-go-eta" }, tool.local ? h(Icon, { name: "cpu", size: 13 }) : null, "~" + fmtSecs(tool.eta)) : null))) : null),
          h("section", { className: "gx-gallery" },
            h("div", { className: "gx-gallery-bar" },
              h("div", { className: "gx-filters" },
                [["all", "All"], ["image", "Images"], ["video", "Videos"], ["audio", "Audio"], ["3d", "3D"], ["fav", "★ Favorites"]].map(function (f) {
                  return h("button", { key: f[0], className: cx("gx-filter", filter === f[0] && "is-on"), onClick: function () { setFilter(f[0]); } }, f[1]);
                })),
              h("input", { className: "gx-search", placeholder: "Search prompts", value: query, onChange: function (e) { setQuery(e.target.value); } }),
              activeCount ? h("span", { className: "gx-running" }, h("i", { className: "gx-dot" }), activeCount + " generating") : null),
            shown.length === 0
              ? h("div", { className: "gx-empty" },
                h("div", { className: "gx-empty-art" }, ["image", "video", "audio", "3d"].map(function (k) { return h("span", { key: k }, h(Icon, { name: k, size: 22 })); })),
                h("h3", null, jobs.length ? "Nothing matches" : "Make something"),
                h("p", { className: "gx-dim" }, jobs.length ? "Try another filter." : "Pick a model on the left, write a prompt and hit Generate. Everything runs on your own GPU."))
              : h("div", { className: "gx-grid" }, shown.map(function (j) {
                return h(Card, { key: j.id, job: j, act: act, now: now });
              })))),
        viewerJob ? h(Viewer, { job: viewerJob, act: act, onClose: function () { setViewerId(null); } }) : null,
        toast ? h("div", { className: cx("gx-toast", toast.kind === "error" && "is-error") }, toast.text) : null);
    }

    // ── registration ─────────────────────────────────────────────────────────
    var inject = ["slots", "locale", "uiWorkspace"];

    function apply(ctx) {
      ctx.effect(function () {
        return ctx.locale.register(NS, { en: { panel: "Generative" }, zh: { panel: "生成" } });
      }, "generative: dictionaries");
      var t = ctx.locale.bind(NS);
      ctx.slots.inject("main", function () {
        return ctx.slots.register({
          name: "main", key: PANEL_ID, locale: NS,
          inject: function () {
            return { onNewChat: function () { ctx.uiWorkspace.startSession(); } };
          },
        }, GenerativePage);
      });
      ctx.slots.inject("sidebar.panellist", function () {
        return ctx.slots.register({
          name: "sidebar.panellist", id: PANEL_ID, order: 11, locale: NS,
          label: function () { return t("panel"); },
        }, SidebarIcon);
      });
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.name = "dsh-generative";
    return module.exports;
  },
});

// ── stylesheet (injected once) ──────────────────────────────────────────────
if (typeof document !== "undefined" && !document.getElementById("dsh-generative-style")) {
  var gxStyle = document.createElement("style");
  gxStyle.id = "dsh-generative-style";
  gxStyle.textContent = String.raw`
.gx-root{--gx-bg:var(--dsw-alias-bg-base,#0d0d10);--gx-l1:var(--dsw-alias-bg-layer-1,#151519);--gx-l2:var(--dsw-alias-bg-layer-2,#1d1d23);--gx-l3:var(--dsw-alias-bg-layer-3,#26262e);
  --gx-b1:var(--dsw-alias-border-l1,rgba(127,127,140,.16));--gx-b2:var(--dsw-alias-border-l2,rgba(127,127,140,.26));
  --gx-t1:var(--dsw-alias-label-primary,#ededf0);--gx-t2:var(--dsw-alias-label-secondary,#a5a5b0);--gx-t3:var(--dsw-alias-label-tertiary,#71717c);
  --gx-hover:var(--dsw-alias-interactive-bg-hover,rgba(127,127,140,.1));--gx-err:var(--dsw-alias-state-error-primary,#f05252);--gx-ok:var(--dsw-alias-state-success-primary,#3ecf8e);--gx-warn:var(--dsw-alias-state-warn-primary,#f5a524);
  --gx-acc:#c8f542;--gx-acc2:#5ef0c8;--gx-acc-ink:#0b0f02;--gx-r:14px;--gx-line:color-mix(in srgb,var(--gx-acc) 72%,var(--gx-t1));
  position:relative;display:flex;flex-direction:column;height:100%;min-height:0;background:var(--gx-bg);color:var(--gx-t1);font-size:13px;overflow:hidden}
.gx-root *{box-sizing:border-box}
.gx-root :is(button,a,input,select,textarea):focus-visible{outline:2px solid var(--gx-line);outline-offset:2px}
.gx-compose,.gx-grid,.gx-viewer-side{scrollbar-width:thin;scrollbar-color:var(--gx-l3) transparent}
.gx-compose::-webkit-scrollbar,.gx-grid::-webkit-scrollbar{width:8px}
.gx-compose::-webkit-scrollbar-thumb,.gx-grid::-webkit-scrollbar-thumb{background:var(--gx-l3);border-radius:8px;border:2px solid var(--gx-bg)}
.gx-center{align-items:center;justify-content:center;gap:10px;color:var(--gx-t2)}
.gx-dim{color:var(--gx-t3)}
.gx-top{display:flex;align-items:center;gap:16px;padding:12px 22px;border-bottom:1px solid var(--gx-b1);flex:none;background:linear-gradient(to bottom,color-mix(in srgb,var(--gx-acc) 4%,var(--gx-bg)),var(--gx-bg))}
.gx-brand{display:flex;align-items:center;gap:9px;font-weight:650;font-size:15px;letter-spacing:-.01em}
.gx-brand-mark{display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:linear-gradient(135deg,var(--gx-acc),var(--gx-acc2));color:var(--gx-acc-ink)}
.gx-cats{display:flex;gap:4px;padding:4px;border-radius:12px;background:var(--gx-l1);border:1px solid var(--gx-b1);margin:0 auto}
.gx-cat{display:flex;align-items:center;gap:7px;padding:7px 16px;border:0;border-radius:9px;background:transparent;color:var(--gx-t2);font:inherit;font-weight:550;cursor:pointer;transition:all .15s}
.gx-cat:hover{color:var(--gx-t1);background:var(--gx-hover)}
.gx-cat.is-on{background:var(--gx-t1);color:var(--gx-bg);box-shadow:0 2px 8px -2px rgba(0,0,0,.35)}
.gx-status{display:flex;align-items:center;gap:7px;padding:6px 11px;border-radius:999px;background:var(--gx-l1);border:1px solid var(--gx-b1);color:var(--gx-t2);font-size:12px;white-space:nowrap}
.gx-dot{width:7px;height:7px;border-radius:50%;background:var(--gx-ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--gx-ok) 22%,transparent);flex:none}
.gx-status.is-busy .gx-dot,.gx-running .gx-dot{background:var(--gx-acc);box-shadow:0 0 0 3px color-mix(in srgb,var(--gx-acc) 25%,transparent);animation:gx-pulse 1.4s ease-in-out infinite}
.gx-status.is-off .gx-dot{background:var(--gx-err);box-shadow:0 0 0 3px color-mix(in srgb,var(--gx-err) 22%,transparent)}
.gx-body{display:flex;flex:1;min-height:0}
.gx-compose{width:390px;flex:none;overflow-y:auto;padding:18px 18px 0;border-right:1px solid var(--gx-b1);display:flex;flex-direction:column;gap:16px;scrollbar-width:thin}
.gx-tools{display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:1fr;gap:8px}
.gx-tool{position:relative;display:flex;flex-direction:column;overflow:hidden;text-align:left;padding:11px 12px 12px;border-radius:12px;border:1px solid var(--gx-b1);background:var(--gx-l1);color:var(--gx-t1);font:inherit;cursor:pointer;transition:border-color .15s,background .15s,transform .15s}
.gx-tool:hover{border-color:var(--gx-b2);transform:translateY(-1px)}
.gx-tool.is-on{border-color:var(--gx-line);background:color-mix(in srgb,var(--gx-acc) 8%,var(--gx-l1));box-shadow:0 0 0 1px var(--gx-line) inset}
.gx-tool-top{display:flex;flex-direction:column-reverse;align-items:flex-start;gap:7px;margin-bottom:5px}
.gx-tool-name{font-weight:640;font-size:13px;line-height:1.25;letter-spacing:-.005em}
.gx-tool-blurb{color:var(--gx-t3);font-size:11.5px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.gx-badge{font-size:9.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding:2px 6px;border-radius:5px;background:var(--gx-l3);color:var(--gx-t2);white-space:nowrap}
.gx-tool.is-on .gx-badge{background:var(--gx-acc);color:var(--gx-acc-ink)}
.gx-tool::after{content:"";position:absolute;right:-30px;top:-30px;width:80px;height:80px;border-radius:50%;background:radial-gradient(var(--gx-acc),transparent 70%);opacity:0;transition:opacity .2s;pointer-events:none}
.gx-tool.is-on::after{opacity:.22}
.gx-form{display:flex;flex-direction:column;gap:16px}
.gx-label{display:block;font-size:10.5px;font-weight:650;color:var(--gx-t3);margin-bottom:8px;letter-spacing:.07em;text-transform:uppercase}
.gx-label .gx-dim{text-transform:none;letter-spacing:0;font-weight:500}
.gx-ref-row{display:flex;gap:8px;flex-wrap:wrap}
.gx-ref{position:relative;width:84px;height:84px;border-radius:11px;overflow:hidden;background:var(--gx-l2);border:1px solid var(--gx-b1)}
.gx-ref img,.gx-ref video{width:100%;height:100%;object-fit:cover;display:block}
.gx-ref-audio{width:100%;height:100%;display:grid;place-items:center;border:0;background:linear-gradient(135deg,var(--gx-l2),var(--gx-l3,var(--gx-l2)));color:var(--gx-t2);cursor:pointer}
.gx-ref-audio:hover{color:var(--gx-t1,inherit)}
.gx-ref-n{position:absolute;left:5px;top:5px;min-width:18px;height:18px;padding:0 5px;border-radius:6px;background:rgba(0,0,0,.6);color:#fff;font-size:10.5px;font-weight:700;display:grid;place-items:center}
.gx-ref-x{position:absolute;right:5px;top:5px;width:20px;height:20px;border-radius:50%;border:0;background:rgba(0,0,0,.65);color:#fff;display:grid;place-items:center;cursor:pointer;opacity:0;transition:opacity .15s}
.gx-ref:hover .gx-ref-x{opacity:1}
.gx-ref-drop{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:84px;height:84px;border-radius:11px;border:1.5px dashed var(--gx-b2);background:transparent;color:var(--gx-t2);font:inherit;font-size:11.5px;line-height:1.4;text-align:center;cursor:pointer;transition:all .15s}
.gx-ref-drop.is-wide{width:100%;height:104px}
.gx-ref-drop:hover,.gx-ref-drop.is-drag{border-color:var(--gx-line);color:var(--gx-t1);background:color-mix(in srgb,var(--gx-acc) 6%,transparent)}
.gx-prompt{border:1px solid var(--gx-b1);border-radius:var(--gx-r);background:var(--gx-l1);padding:11px 12px 8px;transition:border-color .15s,box-shadow .15s}
.gx-prompt:focus-within{border-color:var(--gx-b2);box-shadow:0 0 0 3px color-mix(in srgb,var(--gx-acc) 14%,transparent)}
.gx-prompt-head{display:flex;align-items:center;justify-content:space-between}
.gx-prompt-head .gx-label{margin:0}
.gx-prompt-foot{display:flex;justify-content:space-between;font-size:11px;padding-top:4px}
.gx-textarea{width:100%;resize:vertical;border:0;outline:0;background:transparent;color:var(--gx-t1);font:inherit;font-size:13.5px;line-height:1.55;padding:8px 0 4px;min-height:70px}
.gx-textarea::placeholder{color:var(--gx-t3)}
.gx-lyrics{border:1px solid var(--gx-b1);border-radius:11px;background:var(--gx-l1);padding:9px 11px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
.gx-enhance{display:flex;align-items:center;gap:5px;padding:4px 9px;border-radius:7px;border:1px solid var(--gx-b1);background:var(--gx-l2);color:var(--gx-t2);font:inherit;font-size:11.5px;font-weight:550;cursor:pointer}
.gx-enhance:hover:not(:disabled){color:var(--gx-t1);border-color:var(--gx-line)}
.gx-enhance:disabled{opacity:.45;cursor:default}
.gx-prompt-tools{display:flex;align-items:center;gap:6px}
.gx-model{max-width:190px;padding:4px 6px;border-radius:7px;border:1px solid var(--gx-b1);background:var(--gx-l2);color:var(--gx-t2);font:inherit;font-size:11.5px}
.gx-fields{display:flex;flex-direction:column;gap:14px}
.gx-aspects{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.gx-aspect{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;height:50px;border-radius:9px;border:1px solid var(--gx-b1);background:var(--gx-l1);color:var(--gx-t2);font:inherit;font-size:11px;cursor:pointer}
.gx-aspect-box{border:1.5px solid currentColor;border-radius:2.5px;display:block}
.gx-aspect:hover{color:var(--gx-t1);border-color:var(--gx-b2)}
.gx-aspect.is-on{color:var(--gx-t1);border-color:var(--gx-line);background:color-mix(in srgb,var(--gx-acc) 9%,var(--gx-l1))}
.gx-seg{display:flex;gap:3px;padding:3px;border-radius:10px;background:var(--gx-l1);border:1px solid var(--gx-b1)}
.gx-seg button{flex:1;padding:6px 8px;border:0;border-radius:7px;background:transparent;color:var(--gx-t2);font:inherit;font-size:12px;font-weight:550;cursor:pointer;white-space:nowrap}
.gx-seg button:hover{color:var(--gx-t1)}
.gx-seg button.is-on{background:var(--gx-l3);color:var(--gx-t1);box-shadow:0 1px 2px rgba(0,0,0,.25)}
.gx-select{position:relative}
.gx-select select{width:100%;appearance:none;padding:8px 30px 8px 11px;border-radius:10px;border:1px solid var(--gx-b1);background:var(--gx-l1);color:var(--gx-t1);font:inherit;cursor:pointer}
.gx-select::after{content:"";position:absolute;right:13px;top:50%;width:6px;height:6px;border-right:1.5px solid var(--gx-t2);border-bottom:1.5px solid var(--gx-t2);transform:translateY(-70%) rotate(45deg);pointer-events:none}
.gx-slider{display:flex;align-items:center;gap:12px}
.gx-slider input{flex:1;appearance:none;height:4px;border-radius:4px;background:linear-gradient(90deg,var(--gx-acc) var(--gx-fill),var(--gx-l3) var(--gx-fill));outline:0}
.gx-slider input::-webkit-slider-thumb{appearance:none;width:16px;height:16px;border-radius:50%;background:#fff;border:0;box-shadow:0 1px 4px rgba(0,0,0,.4);cursor:pointer}
.gx-slider input::-moz-range-thumb{width:16px;height:16px;border-radius:50%;background:#fff;border:0;box-shadow:0 1px 4px rgba(0,0,0,.4);cursor:pointer}
.gx-slider-val{min-width:46px;text-align:right;font-variant-numeric:tabular-nums;font-weight:600}
.gx-seed{display:flex;gap:6px}
.gx-seed input{flex:1;padding:8px 11px;border-radius:10px;border:1px solid var(--gx-b1);background:var(--gx-l1);color:var(--gx-t1);font:inherit;font-variant-numeric:tabular-nums;outline:0}
.gx-seed input:focus{border-color:var(--gx-b2)}
.gx-icon-btn{display:inline-grid;place-items:center;width:30px;height:30px;flex:none;border-radius:8px;border:1px solid var(--gx-b1);background:var(--gx-l1);color:var(--gx-t2);cursor:pointer;text-decoration:none;transition:all .12s}
.gx-icon-btn:hover{color:var(--gx-t1);background:var(--gx-l3)}
.gx-icon-btn.is-fav{color:#ffc53d}
.gx-go-wrap{position:sticky;bottom:0;z-index:2;margin-top:-4px;padding:12px 0 18px;background:linear-gradient(to bottom,transparent,var(--gx-bg) 14px)}
.gx-go{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;padding:14px 18px;margin-top:2px;border:0;border-radius:14px;background:linear-gradient(135deg,var(--gx-acc),var(--gx-acc2));color:var(--gx-acc-ink);font:inherit;font-size:14.5px;font-weight:700;cursor:pointer;box-shadow:0 8px 28px -8px color-mix(in srgb,var(--gx-acc) 60%,transparent);transition:transform .12s,filter .12s,opacity .12s}
.gx-go:hover{transform:translateY(-1px);filter:brightness(1.05)}
.gx-go:active{transform:translateY(0)}
.gx-go.is-off{background:var(--gx-l3);color:var(--gx-t3);box-shadow:none;transform:none;filter:none}
.gx-go-eta{display:flex;align-items:center;gap:4px;margin-left:auto;font-size:11.5px;font-weight:600;opacity:.65}
.gx-gallery{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0}
.gx-gallery-bar{display:flex;align-items:center;gap:10px;padding:14px 20px;flex:none;flex-wrap:wrap}
.gx-filters{display:flex;gap:4px;flex-wrap:wrap}
.gx-filter{padding:6px 12px;border-radius:999px;border:1px solid var(--gx-b1);background:transparent;color:var(--gx-t2);font:inherit;font-size:12px;font-weight:550;cursor:pointer}
.gx-filter:hover{color:var(--gx-t1);border-color:var(--gx-b2)}
.gx-filter.is-on{background:var(--gx-l3);color:var(--gx-t1);border-color:var(--gx-b2)}
.gx-search{margin-left:auto;width:200px;padding:7px 12px;border-radius:999px;border:1px solid var(--gx-b1);background:var(--gx-l1);color:var(--gx-t1);font:inherit;font-size:12px;outline:0}
.gx-search:focus{border-color:var(--gx-b2)}
.gx-running{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--gx-t2)}
.gx-grid{flex:1;overflow-y:auto;padding:2px 20px 28px;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;align-content:start;scrollbar-width:thin}
.gx-card{position:relative;display:flex;flex-direction:column;border-radius:16px;overflow:hidden;background:var(--gx-l1);border:1px solid var(--gx-b1);transition:border-color .15s,transform .15s,box-shadow .15s;animation:gx-in .3s ease both}
.gx-card:hover{border-color:var(--gx-b2);transform:translateY(-2px);box-shadow:0 16px 36px -16px rgba(0,0,0,.55)}
.gx-card.is-error{border-color:color-mix(in srgb,var(--gx-err) 35%,var(--gx-b1))}
.gx-card-media{position:relative;aspect-ratio:1/1;background:var(--gx-l2);cursor:zoom-in;overflow:hidden}
.gx-card.is-active .gx-card-media{cursor:default}
.gx-card-audio .gx-card-media{cursor:pointer}
.gx-card-media>img,.gx-card-media>video{width:100%;height:100%;object-fit:cover;display:block;transition:transform .4s}
.gx-card:hover .gx-card-media>img{transform:scale(1.03)}
.gx-media-empty{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:var(--gx-t3);font-size:11.5px;padding:10px;text-align:center;word-break:break-all}
.gx-chip-tool{position:absolute;left:8px;top:8px;padding:3px 8px;border-radius:7px;background:rgba(0,0,0,.55);backdrop-filter:blur(6px);color:#fff;font-size:10.5px;font-weight:600;opacity:0;transition:opacity .15s;pointer-events:none}
.gx-card:hover .gx-chip-tool,.gx-card.is-active .gx-chip-tool{opacity:1}
.gx-count{position:absolute;left:8px;top:8px;transition:opacity .15s;padding:3px 7px;border-radius:7px;background:rgba(0,0,0,.55);color:#fff;font-size:10.5px;font-weight:600}
.gx-fav-dot{position:absolute;right:8px;top:8px;width:22px;height:22px;border-radius:50%;background:rgba(0,0,0,.5);color:#ffc53d;display:grid;place-items:center}
.gx-card-foot{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:flex-end;gap:8px;padding:34px 10px 10px;background:linear-gradient(to top,rgba(0,0,0,.82),rgba(0,0,0,.4) 55%,transparent);opacity:0;transform:translateY(6px);transition:opacity .18s,transform .18s;pointer-events:none}
.gx-card:hover .gx-card-foot,.gx-card:focus-within .gx-card-foot,.gx-card.is-active .gx-card-foot,.gx-card.is-error .gx-card-foot{opacity:1;transform:none;pointer-events:auto}
.gx-card:hover .gx-count{opacity:0}
.gx-card-audio .gx-card-foot{top:0;bottom:auto;align-items:flex-start;padding:10px 10px 34px;background:linear-gradient(to bottom,rgba(0,0,0,.72),transparent)}
.gx-card-audio .gx-chip-tool{display:none}
.gx-card-foot .gx-dim{color:rgba(255,255,255,.7)}
.gx-card-foot .gx-icon-btn{background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.14);color:#fff;backdrop-filter:blur(8px)}
.gx-card-foot .gx-icon-btn:hover{background:rgba(255,255,255,.3)}
.gx-card-foot .gx-icon-btn.is-fav{color:#ffc53d}
.gx-card-prompt{flex:1;min-width:0;font-size:12px;font-weight:500;color:#fff;line-height:1.4;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;text-shadow:0 1px 2px rgba(0,0,0,.5)}
.gx-card-actions{display:flex;gap:4px;flex:none}
.gx-card-actions .gx-icon-btn{width:26px;height:26px;border-radius:7px}
.gx-card-fail{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:16px;text-align:center;color:var(--gx-err);font-size:11.5px;line-height:1.4;overflow:hidden}
.gx-card-fail span{color:var(--gx-t2);display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
.gx-progress{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden}
.gx-progress-glow{position:absolute;inset:-40%;background:conic-gradient(from 0deg,transparent,color-mix(in srgb,var(--gx-acc) 30%,transparent),transparent 40%,color-mix(in srgb,var(--gx-acc2) 25%,transparent),transparent 75%);animation:gx-rot 4s linear infinite;filter:blur(30px);opacity:.7}
.gx-progress-body{position:relative;display:flex;flex-direction:column;align-items:center;gap:7px;width:78%;text-align:center;transform:translateY(-14px)}
.gx-progress-ring{display:grid;place-items:center;width:46px;height:46px;border-radius:50%;background:var(--gx-l1);color:var(--gx-acc);box-shadow:0 0 0 1px var(--gx-b2);animation:gx-pulse 1.8s ease-in-out infinite}
.gx-progress-label{font-size:12px;font-weight:600;color:var(--gx-t1);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gx-progress-time{font-size:11px;color:var(--gx-t2);font-variant-numeric:tabular-nums;min-height:14px}
.gx-bar{width:100%;height:5px;border-radius:5px;background:color-mix(in srgb,var(--gx-t1) 12%,transparent);overflow:hidden}
.gx-bar-thin{height:2px;opacity:.6}
.gx-bar-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--gx-acc),var(--gx-acc2));transition:width .6s ease}
.gx-bar-fill.is-indet{width:35%!important;animation:gx-indet 1.3s ease-in-out infinite}
.gx-audio{position:relative;height:100%;display:flex;flex-direction:column;justify-content:flex-end;gap:10px;padding:14px;background:radial-gradient(120% 100% at 0% 0%,hsl(var(--gx-hue) 70% 45% / .55),transparent 60%),radial-gradient(120% 100% at 100% 100%,hsl(calc(var(--gx-hue) + 70) 70% 45% / .5),transparent 60%),var(--gx-l2)}
.gx-wave{flex:1;display:flex;align-items:center;gap:3px;padding:6px 2px}
.gx-wave span{flex:1;border-radius:3px;background:rgba(255,255,255,.75)}
.gx-audio audio{width:100%;height:32px}
.gx-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:40px;text-align:center}
.gx-empty h3{margin:10px 0 0;font-size:17px}
.gx-empty p{margin:0;max-width:340px;line-height:1.5}
.gx-empty-art{display:flex;gap:10px}
.gx-empty-art span{display:grid;place-items:center;width:52px;height:52px;border-radius:15px;background:var(--gx-l1);border:1px solid var(--gx-b1);color:var(--gx-t2);animation:gx-float 3s ease-in-out infinite}
.gx-empty-art span:nth-child(2){animation-delay:.25s}.gx-empty-art span:nth-child(3){animation-delay:.5s}.gx-empty-art span:nth-child(4){animation-delay:.75s}
.gx-viewer{position:absolute;inset:0;z-index:50;display:grid;place-items:center;padding:24px;background:rgba(5,5,8,.72);backdrop-filter:blur(8px);animation:gx-fade .15s ease both}
.gx-viewer-box{display:flex;width:min(1280px,100%);height:min(820px,100%);border-radius:18px;overflow:hidden;background:var(--gx-l1);border:1px solid var(--gx-b2);box-shadow:0 30px 80px -20px rgba(0,0,0,.7)}
.gx-viewer-stage{position:relative;flex:1;min-width:0;display:grid;place-items:center;background:#08080a}
.gx-viewer-stage>img,.gx-viewer-stage>video{max-width:100%;max-height:100%;object-fit:contain;display:block}
.gx-viewer-audio,.gx-viewer-file{display:flex;flex-direction:column;align-items:center;gap:18px;color:#c9c9d2}
.gx-viewer-audio audio{width:min(460px,80vw)}
.gx-viewer-close{position:absolute;right:12px;top:12px;width:34px;height:34px;border-radius:50%;border:0;background:rgba(255,255,255,.12);color:#fff;display:grid;place-items:center;cursor:pointer}
.gx-viewer-close:hover{background:rgba(255,255,255,.22)}
.gx-viewer-side{width:340px;flex:none;display:flex;flex-direction:column;gap:16px;padding:20px;overflow-y:auto;border-left:1px solid var(--gx-b1)}
.gx-viewer-tool{display:flex;align-items:center;gap:7px;font-weight:620;flex-wrap:wrap}
.gx-viewer-prompt{font-size:13.5px;line-height:1.55;white-space:pre-wrap;color:var(--gx-t1);max-height:240px;overflow-y:auto}
.gx-viewer-lyrics{margin:0;font-size:12px;line-height:1.5;white-space:pre-wrap;color:var(--gx-t2);max-height:180px;overflow-y:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.gx-viewer-params{display:flex;flex-wrap:wrap;gap:5px}
.gx-pill{padding:3px 8px;border-radius:7px;background:var(--gx-l2);border:1px solid var(--gx-b1);font-size:11px;color:var(--gx-t2)}
.gx-pill b{color:var(--gx-t3);font-weight:550}
.gx-file{display:flex;align-items:center;gap:6px;margin-bottom:4px}
.gx-file-main{flex:1;min-width:0;display:flex;align-items:center;gap:7px;padding:6px 9px;border-radius:8px;border:1px solid transparent;background:transparent;color:var(--gx-t2);font:inherit;font-size:12px;cursor:pointer;text-align:left}
.gx-file-main span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gx-file-main:hover{background:var(--gx-hover);color:var(--gx-t1)}
.gx-file.is-on .gx-file-main{border-color:var(--gx-b2);color:var(--gx-t1);background:var(--gx-l2)}
.gx-follow-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.gx-follow{display:flex;align-items:center;gap:7px;padding:9px 10px;border-radius:10px;border:1px solid var(--gx-b1);background:var(--gx-l2);color:var(--gx-t1);font:inherit;font-size:12px;font-weight:550;cursor:pointer;text-align:left}
.gx-follow:hover{border-color:var(--gx-line);background:color-mix(in srgb,var(--gx-acc) 8%,var(--gx-l2))}
.gx-viewer-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:6px}
.gx-btn{display:inline-flex;align-items:center;gap:6px;padding:7px 11px;border-radius:9px;border:1px solid var(--gx-b1);background:var(--gx-l2);color:var(--gx-t1);font:inherit;font-size:12px;font-weight:550;cursor:pointer;text-decoration:none}
.gx-btn:hover{background:var(--gx-l3)}
.gx-btn.is-fav{color:#ffc53d}
.gx-btn-danger:hover{color:var(--gx-err);border-color:color-mix(in srgb,var(--gx-err) 40%,transparent)}
.gx-toast{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);z-index:60;max-width:min(560px,90%);padding:10px 16px;border-radius:12px;background:var(--dsw-alias-toast-bg,#2a2a31);color:var(--dsw-alias-toast-label,#fff);font-size:12.5px;line-height:1.45;box-shadow:0 10px 30px -10px rgba(0,0,0,.6);animation:gx-up .2s ease both;word-break:break-word}
.gx-toast.is-error{background:color-mix(in srgb,var(--gx-err) 85%,#000);color:#fff}
.gx-spin{animation:gx-rot 1s linear infinite}
.gx-pulse{animation:gx-pulse 1.4s ease-in-out infinite}
@keyframes gx-rot{to{transform:rotate(360deg)}}
@keyframes gx-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.6;transform:scale(.94)}}
@keyframes gx-indet{0%{transform:translateX(-110%)}100%{transform:translateX(300%)}}
@keyframes gx-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes gx-fade{from{opacity:0}to{opacity:1}}
@keyframes gx-up{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}
@keyframes gx-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
@media (max-width:980px){.gx-body{flex-direction:column;overflow-y:auto}.gx-compose{width:100%;border-right:0;border-bottom:1px solid var(--gx-b1);overflow:visible}.gx-gallery{min-height:70vh}.gx-grid{overflow:visible}.gx-viewer-box{flex-direction:column}.gx-viewer-side{width:100%;border-left:0;border-top:1px solid var(--gx-b1);max-height:45%}.gx-top{flex-wrap:wrap}.gx-cats{margin:0}}
@media (max-width:560px){.gx-tools{grid-template-columns:1fr}.gx-search{width:100%;margin-left:0}.gx-grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));padding:2px 12px 20px}.gx-compose{padding:14px}.gx-cat{padding:7px 10px}}
@media (hover:none){.gx-card-foot{opacity:1;transform:none;pointer-events:auto}.gx-ref-x{opacity:1}}
@media (prefers-reduced-motion:reduce){.gx-root *{animation:none!important;transition:none!important}}
`;
  document.head.appendChild(gxStyle);
}
