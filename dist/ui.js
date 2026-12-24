// Panneau Studio de la traduction : un texte, une langue, le résultat à côté.
// La traduction est faite par le modèle de langage en service sur la machine.
(function () {
  "use strict";

  // ── Le gabarit du panneau ─────────────────────────────────────────────────
  // Rendu dans le document, avec les seules classes de l'application : le
  // thème clair ou sombre s'applique sans rien recopier. Le texte passe par
  // `textContent`, jamais par du HTML assemblé.

  /** Les propriétés de style se posent une à une, jamais par l'attribut
   *  `style` : la politique de sécurité de l'application peut le bloquer. */
  function poser(noeud, styles) {
    for (const [cle, valeur] of Object.entries(styles || {})) noeud.style[cle] = valeur;
    return noeud;
  }

  function el(balise, attributs, enfants, styles) {
    const noeud = document.createElement(balise);
    for (const [cle, valeur] of Object.entries(attributs || {})) {
      if (valeur === false || valeur == null) continue;
      noeud.setAttribute(cle, valeur === true ? "" : String(valeur));
    }
    noeud.append(...(enfants || []));
    return poser(noeud, styles);
  }

  function pont() {
    return window.locaryn || window.LocarynPluginAPI || null;
  }

  function texteErreur(e) {
    return String((e && e.message) || e)
      .replace(/^Error:\s*/, "")
      .replace(/^JSON-RPC error: code=-?\d+, message=/, "");
  }

  /** Appeler un outil du morph ; sa réponse arrive en texte JSON. */
  async function appeler(outil, entree) {
    const api = pont();
    if (!api || !api.invokeExtensionTool) {
      throw new Error("L'application ne répond pas à ce panneau. Rouvrez le Studio.");
    }
    const brut = await api.invokeExtensionTool(outil, entree || {});
    if (typeof brut !== "string") return brut;
    try {
      return JSON.parse(brut);
    } catch (_) {
      // Un outil peut aussi rendre un message en clair : c'est lui qu'on montre.
      throw new Error(brut || "Réponse vide.");
    }
  }

  function bloc(titre, enfants) {
    const tete = titre ? [el("h3", { class: "locaryn-gen-label" }, [titre], { margin: "0" })] : [];
    return el("section", { class: "locaryn-gen-block" }, [...tete, ...enfants]);
  }

  function indication(texte) {
    return el("p", { class: "locaryn-field-hint" }, texte ? [texte] : []);
  }

  function champ(libelle, controle, aide) {
    const enfants = [el("label", { class: "locaryn-field-label", for: controle.id }, [libelle]), controle];
    if (aide) enfants.push(indication(aide));
    return el("div", { class: "locaryn-field" }, enfants, { minWidth: "0" });
  }

  function liste(id, choix, valeur) {
    const s = el("select", { class: "locaryn-select", id: id }, choix.map(([v, nom]) => el("option", { value: v }, [nom])));
    s.value = valeur;
    return s;
  }

  function bouton(texte, genre, action) {
    const b = el("button", { type: "button", class: genre === "principal" ? "locaryn-btn-primary" : "locaryn-btn-ghost" }, [texte], {
      minHeight: "40px",
    });
    b.addEventListener("click", action);
    return b;
  }

  /** Deux colonnes dès que la place mesurée le permet, une seule sinon. */
  function colonnes(gauche, droite, seuil, largeurMax) {
    const grille = el("div", {}, [gauche, droite], {
      display: "grid",
      alignItems: "start",
      gap: "16px",
      width: "100%",
      maxWidth: largeurMax || "none",
      gridTemplateColumns: "minmax(0,1fr)",
    });
    new ResizeObserver(() => {
      const voulu = grille.getBoundingClientRect().width >= seuil ? "minmax(0,1fr) minmax(0,1fr)" : "minmax(0,1fr)";
      if (grille.style.gridTemplateColumns !== voulu) grille.style.gridTemplateColumns = voulu;
    }).observe(grille);
    return grille;
  }

  /** La zone de résultat : vide, en cours, en erreur ou remplie. */
  function zoneResultat(titre, vide) {
    const contenu = el("div", { "aria-live": "polite" }, [], { display: "flex", flexDirection: "column", gap: "12px", minWidth: "0" });
    const noeud = bloc(titre, [contenu]);
    let horloge = 0;
    const montrer = (enfants) => {
      clearInterval(horloge);
      contenu.replaceChildren(...enfants);
    };
    const zone = {
      noeud: noeud,
      vider: () => montrer([indication(vide)]),
      erreur: (e) => montrer([el("div", { class: "locaryn-gen-error", role: "alert" }, [texteErreur(e)], { overflowWrap: "anywhere" })]),
      remplir: montrer,
      /** L'attente dit depuis combien de temps : un moteur local peut être lent. */
      attendre: (texte) => {
        const depart = Date.now();
        const secondes = el("span", { "aria-hidden": "true" });
        montrer([el("p", { class: "locaryn-field-hint", role: "status" }, [texte, secondes])]);
        horloge = setInterval(() => {
          if (!secondes.isConnected) return clearInterval(horloge);
          secondes.textContent = " " + Math.floor((Date.now() - depart) / 1000) + " s";
        }, 1000);
      },
    };
    zone.vider();
    return zone;
  }

  /** Un bouton qui lance un travail : désactivé tant qu'il manque une saisie,
   *  et pendant le travail. L'échec s'affiche dans la zone de résultat. */
  function lancer(b, zone, attente, pret, travail) {
    let occupe = false;
    const libelle = b.textContent;
    const actualiser = () => {
      b.disabled = occupe || !pret();
      b.textContent = occupe ? attente : libelle;
    };
    b.addEventListener("click", async () => {
      if (occupe || !pret()) return;
      occupe = true;
      actualiser();
      zone.attendre(attente);
      try {
        zone.remplir(await travail());
      } catch (e) {
        console.warn("[panneau]", e);
        zone.erreur(e);
      } finally {
        occupe = false;
        actualiser();
      }
    });
    actualiser();
    return actualiser;
  }

  function boutonCopier(texte) {
    return bouton("Copier", "discret", async (ev) => {
      const b = ev.currentTarget;
      try {
        await navigator.clipboard.writeText(texte);
        b.textContent = "Copié";
      } catch (e) {
        console.warn("[panneau] copie :", e);
        b.textContent = "Copie refusée";
      }
      setTimeout(() => (b.textContent = "Copier"), 1600);
    });
  }

  function texteRendu(texte) {
    return el("div", {}, [texte], { whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: "1.6", fontSize: "var(--text-base)" });
  }

  // ── Traduction ────────────────────────────────────────────────────────────
  const LANGUES = [
    ["en", "Anglais"],
    ["fr", "Français"],
    ["es", "Espagnol"],
    ["de", "Allemand"],
    ["zh", "Chinois"],
    ["ja", "Japonais"],
  ];

  class LocarynTranslationPanel extends HTMLElement {
    connectedCallback() {
      if (this.firstChild) return;
      this.style.display = "block";
      const texte = el("textarea", { class: "locaryn-textarea", id: "tr-texte", rows: 9, placeholder: "Le texte à traduire" });
      const langue = liste("tr-langue", LANGUES, "en");
      const zone = zoneResultat("Traduction", "La traduction s'affichera ici.");
      const b = bouton("Traduire", "principal", () => {});
      const actualiser = lancer(b, zone, "Traduction en cours…", () => texte.value.trim() !== "", async () => {
        const r = await appeler("translate_text", { text: texte.value, target_lang: langue.value });
        if (!r || typeof r.translated_text !== "string" || !r.translated_text.trim()) {
          throw new Error("Le moteur n'a rien traduit.");
        }
        return [texteRendu(r.translated_text), el("div", { class: "locaryn-field-actions" }, [boutonCopier(r.translated_text)])];
      });
      texte.addEventListener("input", actualiser);
      const saisie = bloc("", [
        champ("Texte source", texte),
        champ("Traduire en", langue),
        el("div", { class: "locaryn-field-actions" }, [b]),
        indication("Fait par le modèle de langage en service sur cette machine : rien n'est envoyé ailleurs."),
      ]);
      this.append(colonnes(saisie, zone.noeud, 760, "1280px"));
    }
  }

  if (!customElements.get("locaryn-translation-panel")) {
    customElements.define("locaryn-translation-panel", LocarynTranslationPanel);
  }
})();
