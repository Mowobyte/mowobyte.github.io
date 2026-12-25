// Kommentarbereich unter jedem Projekt. Bleibt unsichtbar, solange API leer ist.
{
  const API = "https://mowobyte-comments.mowobyte.workers.dev";
  const T = {
    de: {
      title: "Kommentare", none: "Noch keine Kommentare. Schreib den ersten!", load: "Kommentare werden geladen …",
      fail: "Kommentare konnten gerade nicht geladen werden.", name: "Name", text: "Kommentar", send: "Kommentar senden",
      sending: "Wird gesendet …", thanks: "Danke! Dein Kommentar erscheint, sobald er freigegeben ist.",
      err: "Das hat nicht geklappt. Bitte später noch einmal versuchen.", rate: "Bitte warte ein paar Minuten, bevor du weitere Kommentare schreibst.",
      note: "Kein Konto nötig. Kommentare erscheinen nach Freigabe. Gespeichert werden nur Name, Text und Zeitpunkt.", locale: "de-DE", privacy: "datenschutz/", privacyLabel: "Datenschutz",
    },
    en: {
      title: "Comments", none: "No comments yet. Be the first!", load: "Loading comments …",
      fail: "Comments could not be loaded right now.", name: "Name", text: "Comment", send: "Post comment",
      sending: "Sending …", thanks: "Thanks! Your comment will appear once it has been approved.",
      err: "That didn't work. Please try again later.", rate: "Please wait a few minutes before posting more comments.",
      note: "No account needed. Comments appear after approval. Only your name, text and the time are stored.", locale: "en-GB", privacy: "privacy/", privacyLabel: "Privacy policy",
    },
  };
  const lang = document.documentElement.lang === "en" ? "en" : "de";
  const t = T[lang];
  const el = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  let savedName = "";
  try { savedName = localStorage.getItem("cmt-name") || ""; } catch (_) {}

  if (API) for (const box of document.querySelectorAll(".cmt[data-page]")) {
    const page = box.dataset.page;
    const list = el("div", { className: "cmt-list" }, [el("p", { className: "note", textContent: t.load })]);
    const started = Date.now();
    const name = el("input", { id: "cmt-name-" + page, name: "name", maxLength: 40, required: true, autocomplete: "nickname", value: savedName });
    const text = el("textarea", { id: "cmt-text-" + page, name: "text", maxLength: 2000, required: true, rows: 4 });
    const trap = el("input", { name: "website", tabIndex: -1, autocomplete: "off" });
    const btn = el("button", { type: "submit", className: "btn", textContent: t.send });
    const msg = el("p", { className: "cmt-msg", role: "status" });
    const form = el("form", { className: "cmt-form" }, [
      el("label", { htmlFor: name.id, textContent: t.name }), name,
      el("label", { htmlFor: text.id, textContent: t.text }), text,
      el("div", { className: "cmt-trap", ariaHidden: "true" }, [trap]),
      btn, msg, el("p", { className: "note" }, [t.note + " ", el("a", { href: t.privacy, textContent: t.privacyLabel })]),
    ]);
    box.append(el("h3", { textContent: t.title }), list, form);

    const show = (items) => {
      list.replaceChildren();
      if (!items.length) return list.append(el("p", { className: "note", textContent: t.none }));
      for (const c of items) list.append(el("article", { className: "cmt-item" }, [
        el("div", { className: "cmt-head" }, [el("b", { textContent: c.name }), " ", el("span", { className: "note", textContent: new Date(c.created).toLocaleDateString(t.locale, { day: "numeric", month: "long", year: "numeric" }) })]),
        el("p", { textContent: c.text }),
      ]));
    };
    fetch(API + "/api/comments?page=" + encodeURIComponent(page))
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => show(d.comments || []))
      .catch(() => list.replaceChildren(el("p", { className: "note", textContent: t.fail })));

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      btn.disabled = true; msg.textContent = t.sending;
      try {
        const r = await fetch(API + "/api/comments", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ page, lang, name: name.value, text: text.value, website: trap.value, t: started }),
        });
        if (r.status === 429) msg.textContent = t.rate;
        else if (!r.ok) msg.textContent = t.err;
        else {
          msg.textContent = t.thanks; text.value = "";
          try { localStorage.setItem("cmt-name", name.value.trim()); } catch (_) {}
        }
      } catch (_) { msg.textContent = t.err; }
      btn.disabled = false;
    });
  }
}
