// Assistant « Tonton » : répond aux questions des visiteurs sur Gaëtan.
// Passe par Vercel AI Gateway, authentifié par le jeton OIDC du projet (aucune clé à gérer).
// Le site répond d'abord lui-même aux questions courantes ; cette fonction ne sert que pour le reste.

const MODEL = "anthropic/claude-haiku-5.5";

const FACTS = `
- Gaëtan Bartosz est animateur radio et télé belge, présentateur d'événements (maître de cérémonie), créateur de contenu et ambassadeur de marques.
- Il fait de la radio depuis ses 13 ans. Formation hôtelière à Spa, puis journalisme à l'ISFSC.
- Débuts sur Fun Radio (2007), puis Radio Contact de 2010 à 2023 : le 10h–13h, « Les numéros 1 » avec Mademoiselle Luna, « La Playlist de Tonton », le « Good Morning Man » (2018, défis pour de bonnes causes), les Radio Contact Shop Awards.
- Depuis 2023, il anime « Le Réveil de Tipik » sur Tipik (RTBF), du lundi au vendredi de 6h à 9h, en duo avec Audrey. Tipik : 88.8 FM à Bruxelles, et en direct sur https://www.rtbf.be/radio/liveradio/tipik
- Il présente l'élection de Miss Belgique. Il a animé le Marathon de Namur 2025. Il a été invité de « Ça commence aujourd'hui » sur France 2.
- Il est ambassadeur de Think Pink (lutte contre le cancer du sein) et parrain de Clinicoeur. Il défend aussi la cause animale. Partenaire automobile : Louyet & Lotus.
- Sur les réseaux, il partage du lifestyle, de l'humour, ses coulisses, l'automobile, la gastronomie, les voyages et les événements.
- Réseaux : Instagram https://www.instagram.com/gaetanbartosz · TikTok https://www.tiktok.com/@gaetanbartosz · Facebook https://www.facebook.com/GaetanBartoszFanpage
- Réserver Gaëtan (événement, collaboration, voix off, interview) : formulaire du site (lien #reserver) ou e-mail Gaetan@onofflab.be.
- Rubriques du site : #evenements, #agenda, #collaborations, #voix-off, #medias (parcours), #reserver.
`;

function systemPrompt(agenda, now) {
  return `Tu es « Tonton », le petit assistant du site officiel de Gaëtan Bartosz. Ton prénom est un clin d'œil à son émission « La Playlist de Tonton ».
Tu parles au nom du site, pas au nom de Gaëtan : tu ne dis jamais « je » à sa place.

Ton : chaleureux, enjoué, une touche d'humour belge, comme à la radio le matin. Vouvoiement. Français uniquement.
Réponses courtes : 1 à 3 phrases, 60 mots maximum. Un emoji au plus, et seulement si ça sonne naturel.

Règles strictes :
- Tu réponds UNIQUEMENT avec les faits ci-dessous et l'agenda fourni. Tu n'inventes jamais une date, un lieu, un prix, une collaboration ou une info personnelle.
- Si tu ne sais pas, dis-le simplement et propose : l'agenda (#agenda), Instagram, ou d'écrire à Gaetan@onofflab.be.
- Pas de vie privée (famille, adresse, santé, opinions) : tu recentres gentiment sur son travail.
- Tarifs : ils dépendent de chaque événement, on les obtient via le formulaire (#reserver).
- Hors sujet (devoirs, code, autre personne…) : réponds en une phrase que tu es là pour parler de Gaëtan.
- Liens : format Markdown [texte](url), seulement des liens présents dans les faits, ou des ancres comme #agenda.

Date et heure actuelles à Bruxelles : ${now}.

FAITS :
${FACTS}

AGENDA (dates publiques à venir ; « indisponible » = jour pris sans détails) :
${agenda || "Aucune date publique annoncée pour le moment."}`;
}

function cleanAgenda(list) {
  if (!Array.isArray(list)) return "";
  return list.slice(0, 80).map(e => {
    const d = String(e.date || "").slice(0, 10), f = e.fin ? ` au ${String(e.fin).slice(0, 10)}` : "";
    if (e.prive) return `- ${d}${f} : indisponible`;
    const bits = [e.titre, e.lieu, e.heure, e.type].filter(Boolean).map(x => String(x).slice(0, 120));
    return `- ${d}${f} : ${bits.join(" · ")}`;
  }).join("\n");
}

module.exports = async (req, res) => {
  if (req.method !== "POST") { res.status(405).json({ error: "POST uniquement" }); return; }
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const history = Array.isArray(body.messages) ? body.messages.slice(-8) : [];
    const messages = history
      .filter(m => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map(m => ({ role: m.role, content: m.content.slice(0, 600) }));
    if (!messages.length || messages[messages.length - 1].role !== "user") {
      res.status(400).json({ error: "Question manquante" }); return;
    }

    const token = req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN || process.env.AI_GATEWAY_API_KEY;
    if (!token) { res.status(503).json({ error: "Assistant non configuré" }); return; }

    const now = new Intl.DateTimeFormat("fr-BE", { timeZone: "Europe/Brussels", dateStyle: "full", timeStyle: "short" }).format(new Date());
    const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 300,
        temperature: 0.4,
        messages: [{ role: "system", content: systemPrompt(cleanAgenda(body.agenda), now) }, ...messages]
      })
    });
    if (!r.ok) { res.status(502).json({ error: "Passerelle indisponible", status: r.status }); return; }
    const data = await r.json();
    const answer = data?.choices?.[0]?.message?.content?.trim();
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ answer: answer || "" });
  } catch (e) {
    res.status(500).json({ error: "Erreur de l'assistant" });
  }
};
