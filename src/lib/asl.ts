/**
 * ASL helpers: an English -> ASL-style gloss approximation, plus reference
 * data (grammar, facial grammar, US Deaf culture) used by the /learn page.
 *
 * Pure TypeScript. No React, no imports.
 *
 * IMPORTANT: this is NOT a translator. ASL is a natural language with its own
 * grammar that uses space, classifiers, role shift and facial grammar. The
 * glossing below is a small set of conservative heuristics for teaching.
 */

// ---------------------------------------------------------------------------
// Gloss heuristics
// ---------------------------------------------------------------------------

type Kind = "word" | "time" | "wh" | "neg" | "negFixed";
interface Item {
  gloss: string;
  kind: Kind;
}

/** Articles and copulas/auxiliaries ASL generally does not sign. */
const ARTICLES = new Set(["a", "an", "the"]);
const COPULAS = new Set([
  "is", "am", "are", "was", "were", "be", "been", "being", "do", "does", "did",
]);
const PAST_MARKERS = new Set(["was", "were", "did", "been"]);

const WH_WORDS = new Set([
  "what", "where", "who", "whom", "when", "why", "how", "which",
]);

/** Words that start a yes/no question in English. */
const YN_STARTERS = new Set([
  "is", "are", "am", "do", "does", "did", "can", "could", "will", "would",
  "should", "have", "has", "was", "were",
]);

const PRONOUNS: Record<string, string> = {
  i: "ME",
  me: "ME",
  my: "MY",
  mine: "MINE",
  you: "YOU",
  your: "YOUR",
  yours: "YOURS",
  we: "WE",
  us: "WE",
  our: "OUR",
  they: "THEY",
  them: "THEY",
  he: "IX-3",
  she: "IX-3",
  him: "IX-3",
  her: "IX-3",
  it: "IX-3",
};

/** Contractions expanded before processing. */
const CONTRACTIONS: Record<string, string[]> = {
  "i'm": ["i"],
  "you're": ["you"],
  "we're": ["we"],
  "they're": ["they"],
  "he's": ["he"],
  "she's": ["she"],
  "it's": ["it"],
  "that's": ["that"],
  "what's": ["what"],
  "where's": ["where"],
  "who's": ["who"],
  "how's": ["how"],
  "when's": ["when"],
  "why's": ["why"],
  "i'll": ["i", "will"],
  "you'll": ["you", "will"],
  "we'll": ["we", "will"],
  "they'll": ["they", "will"],
  "don't": ["not"],
  "doesn't": ["not"],
  "didn't": ["not"],
  "isn't": ["not"],
  "aren't": ["not"],
  "wasn't": ["not"],
  "weren't": ["not"],
  "won't": ["will", "not"],
  "wouldn't": ["would", "not"],
  "shouldn't": ["should", "not"],
  "couldn't": ["could", "not"],
  "haven't": ["have", "not"],
  "hasn't": ["have", "not"],
  "can't": ["can't"],
  "cannot": ["can't"],
};
// The same, typed without the apostrophe. Only where that isn't another word (not "well", "were", "wont", "its").
for (const c of ["i'm", "you're", "they're", "that's", "what's", "where's", "who's", "how's", "don't", "doesn't", "didn't", "isn't",
  "aren't", "wasn't", "weren't", "wouldn't", "shouldn't", "couldn't", "haven't", "hasn't", "can't"])
  CONTRACTIONS[c.replace("'", "")] = CONTRACTIONS[c];

/** Negation words. NOT is moved after the verb; the others stay in place. */
const NEG_MOVABLE = new Set(["not"]);
const NEG_FIXED = new Set(["never", "no", "can't"]);

/** Single time words that are fronted (time-topic-comment). */
const TIME_WORDS = new Set([
  "today", "tomorrow", "yesterday", "now", "tonight", "later", "soon",
  "morning", "afternoon", "evening", "night",
]);
const TIME_PREFIX = new Set(["next", "last", "this", "every"]);
const TIME_UNITS = new Set([
  "week", "month", "year", "night", "morning", "afternoon", "evening",
  "day", "weekend",
]);

/** Fixed greetings/phrases handled as one gloss before any rule applies. */
const PHRASES: Record<string, string[]> = {
  "thank you": ["THANK-YOU"],
  "good morning": ["GOOD-MORNING"],
  "good afternoon": ["GOOD-AFTERNOON"],
  "good evening": ["GOOD-EVENING"],
  "good night": ["GOOD-NIGHT"],
  "how many": ["HOW-MANY"],
  "how much": ["HOW-MUCH"],
};

const APPROX_NOTE =
  "This is an approximation for learning. Real ASL is a full language that uses space, classifiers, role shift and facial grammar, so a Deaf signer may sign the same idea quite differently.";

function clean(word: string): string {
  return word
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9'-]/g, "");
}

/**
 * Convert lowercase English words to an ASL-style gloss order.
 *
 * Rules (applied in this order):
 *  1. Fixed phrases (THANK-YOU, GOOD-MORNING, HOW-MANY) become one gloss.
 *  2. Articles and copulas/auxiliaries are dropped.
 *  3. Pronouns are mapped to ME / YOU / MY ...; he/she/it become IX-3 (a
 *     point to a referent set up in space).
 *  4. Time words are fronted (time -> topic -> comment).
 *  5. NOT is moved after the verb that follows it; NEVER / NO / CAN'T stay.
 *  6. In WH-questions the WH word moves to the end of the clause.
 *  7. Yes/no questions are flagged (raised brows), but word order is kept.
 */
export function toAslGloss(
  words: string[],
  isQuestion?: boolean,
): { gloss: string[]; notes: string[] } {
  const notes: string[] = [];
  const hasQMark = words.some((w) => w.includes("?"));

  // Clean and expand contractions.
  const toks: string[] = [];
  for (const raw of words) {
    const c = clean(raw);
    if (!c) continue;
    const exp = CONTRACTIONS[c];
    if (exp) toks.push(...exp);
    else toks.push(c);
  }
  if (toks.length === 0) {
    return { gloss: [], notes: [APPROX_NOTE] };
  }

  // Question type.
  const startsWithWh = WH_WORDS.has(toks[0]);
  const hasWh = toks.some((t) => WH_WORDS.has(t));
  const asked = !!isQuestion || hasQMark;
  const isWhQuestion = startsWithWh || (asked && hasWh);
  const isYesNo =
    !isWhQuestion && (asked || YN_STARTERS.has(toks[0]) );

  // Build items.
  const items: Item[] = [];
  let droppedArticle = false;
  let droppedCopula = false;
  let droppedPast = false;
  let droppedTo = false;
  let timeAfterOther = false;

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const next = toks[i + 1];

    // 1. Fixed phrases (two-word lookahead).
    if (next && PHRASES[`${t} ${next}`]) {
      const phrase = PHRASES[`${t} ${next}`];
      const isTimeish = /^GOOD-(MORNING|AFTERNOON|EVENING|NIGHT)$/.test(phrase[0]);
      const isWhPhrase = phrase[0].startsWith("HOW-");
      items.push({
        gloss: phrase[0],
        kind: isWhPhrase && isWhQuestion ? "wh" : isTimeish ? "word" : "word",
      });
      i++;
      continue;
    }
    if (t === "thanks") {
      items.push({ gloss: "THANK-YOU", kind: "word" });
      continue;
    }

    // "how are you" is a fixed greeting; keep HOW first as signers do.
    if (t === "how" && toks[i + 1] === "are" && toks[i + 2] === "you") {
      items.push({ gloss: "HOW", kind: "word" }, { gloss: "YOU", kind: "word" });
      notes.push(
        "\"How are you?\" is commonly signed HOW YOU, so HOW was left at the start rather than moved to the end.",
      );
      i += 2;
      continue;
    }

    // 2. Articles / copulas.
    if (ARTICLES.has(t)) {
      droppedArticle = true;
      continue;
    }
    if (COPULAS.has(t)) {
      // "do" / "be" as a main verb at the end of the clause is kept.
      const isLast = i === toks.length - 1;
      if (!(isLast && (t === "do" || t === "be"))) {
        droppedCopula = true;
        if (PAST_MARKERS.has(t)) droppedPast = true;
        continue;
      }
    }
    if (t === "to") {
      droppedTo = true;
      continue;
    }

    // 3. Negation.
    if (NEG_MOVABLE.has(t)) {
      items.push({ gloss: "NOT", kind: "neg" });
      continue;
    }
    if (NEG_FIXED.has(t)) {
      items.push({ gloss: t.toUpperCase(), kind: "negFixed" });
      continue;
    }

    // 4. Time: next/last/this/every + unit.
    if (TIME_PREFIX.has(t) && next && TIME_UNITS.has(next)) {
      items.push({ gloss: `${t.toUpperCase()}-${next.toUpperCase()}`, kind: "time" });
      i++;
      continue;
    }
    if (TIME_WORDS.has(t)) {
      items.push({ gloss: t.toUpperCase(), kind: "time" });
      continue;
    }

    // 5. WH words (only treated as WH when the sentence is a WH-question).
    if (WH_WORDS.has(t)) {
      const g = t === "whom" ? "WHO" : t.toUpperCase();
      items.push({ gloss: g, kind: isWhQuestion ? "wh" : "word" });
      continue;
    }

    // 6. Pronouns and everything else.
    const pron = PRONOUNS[t];
    items.push({ gloss: pron ?? t.toUpperCase().replace(/'/g, "'"), kind: "word" });
  }

  // Did any time word come after a non-time word?
  let seenOther = false;
  for (const it of items) {
    if (it.kind === "time" && seenOther) timeAfterOther = true;
    if (it.kind !== "time") seenOther = true;
  }

  // Assemble: time first, then body, then WH last.
  const time = items.filter((i) => i.kind === "time");
  const wh = items.filter((i) => i.kind === "wh");
  const body = items.filter((i) => i.kind !== "time" && i.kind !== "wh");

  const arranged: Item[] = [];
  let movedNot = false;
  for (let i = 0; i < body.length; i++) {
    const it = body[i];
    const nxt = body[i + 1];
    if (it.kind === "neg" && nxt && nxt.kind === "word") {
      arranged.push(nxt, it);
      movedNot = true;
      i++;
    } else {
      arranged.push(it);
    }
  }

  const out = [...time, ...arranged, ...wh];
  const gloss = out.map((i) => i.gloss);

  // Notes.
  if (droppedArticle) {
    notes.push("Dropped articles (a, an, the): ASL does not have them. Definiteness comes from pointing (indexing) and context.");
  }
  if (droppedCopula) {
    notes.push("Dropped forms of be/do (is, am, are, was, were, do, does, did): ASL usually has no copula, and these helper verbs are not signed.");
  }
  if (droppedPast) {
    notes.push("Past tense is not shown on the verb. ASL uses a time sign (YESTERDAY, BEFORE) or FINISH to set the timeframe.");
  }
  if (droppedTo) {
    notes.push("Dropped \"to\": infinitive and directional \"to\" is usually carried by the verb's movement or context.");
  }
  if (time.length > 0 && timeAfterOther) {
    notes.push(
      `Time-first: moved ${time.map((t) => t.gloss).join(", ")} to the front. ASL typically sets the timeframe first (time, topic, comment).`,
    );
  } else if (time.length > 0) {
    notes.push("Time sign is at the front, which matches ASL's time-first pattern.");
  }
  if (isWhQuestion) {
    if (wh.length > 0) {
      notes.push(
        `WH-question: ${wh.map((w) => w.gloss).join(", ")} moved to the end of the clause (a WH sign can also appear at the start or both places). Use lowered, furrowed brows and a slight head tilt/forward lean for the whole question.`,
      );
    } else {
      notes.push("WH-question: use lowered, furrowed brows for the whole question.");
    }
  } else if (isYesNo) {
    notes.push(
      "Yes/no question: word order stays the same. Raise your eyebrows, tilt the head slightly forward, and hold the last sign a moment while waiting for a reply.",
    );
  }
  if (body.some((i) => i.kind === "neg" || i.kind === "negFixed")) {
    notes.push(
      movedNot
        ? "Negation: NOT is placed after the verb. Shake your head while signing the negated part of the sentence."
        : "Negation: shake your head across the negated phrase (NOT is usually signed after the verb).",
    );
  }
  notes.push(APPROX_NOTE);

  return { gloss, notes };
}

// ---------------------------------------------------------------------------
// Reference data
// ---------------------------------------------------------------------------

export const NON_MANUAL_MARKERS: { name: string; what: string; when: string }[] = [
  {
    name: "Raised eyebrows",
    what: "Brows up, often with the head tilted slightly forward.",
    when: "Yes/no questions, topics (the \"what I am about to talk about\" part), the IF-clause of a conditional, and the set-up of a rhetorical question.",
  },
  {
    name: "Furrowed (lowered) eyebrows",
    what: "Brows drawn down and together.",
    when: "WH-questions (who, what, where, when, why, how, which), usually held across the whole question.",
  },
  {
    name: "Headshake",
    what: "Side-to-side head movement while signing.",
    when: "Negation. It runs across the negated phrase, not just on the sign NOT.",
  },
  {
    name: "Head nod",
    what: "Repeated up-and-down head movement.",
    when: "Affirmation, agreement, emphasis, or confirming a statement.",
  },
  {
    name: "Head tilt and forward lean",
    what: "Head or upper body angled toward the other person.",
    when: "Questions and showing engagement or interest; combined with brow position to mark the question type.",
  },
  {
    name: "MM (lips pressed together)",
    what: "Lips together, slightly pushed out.",
    when: "An adverb meaning done in a normal, ordinary way (for example DRIVE with MM: drive normally, with ease).",
  },
  {
    name: "CHA (mouth open wide)",
    what: "Mouth open, tongue relaxed.",
    when: "An adverb or adjective for large size or big amount (for example a big thing).",
  },
  {
    name: "TH (tongue between teeth)",
    what: "Tongue tip visible between the teeth.",
    when: "An adverb meaning carelessly or without paying attention (for example DRIVE with TH: drive carelessly).",
  },
  {
    name: "CS (cheek to shoulder)",
    what: "Shoulder raised toward the cheek, often with a slight tilt.",
    when: "An adverb meaning very near in time or space (recently, close by).",
  },
  {
    name: "Puffed cheeks",
    what: "Cheeks filled with air.",
    when: "Describing something large, thick, or very full; it adds size to an adjective.",
  },
  {
    name: "Eye gaze",
    what: "Where the eyes look.",
    when: "Pointing to referents set up in space, making eye contact with the addressee, and looking at the hands when describing with classifiers. Gaze shifts also help mark role shift.",
  },
  {
    name: "Body shift and role shift",
    what: "Shoulders or torso shift to a new position, often with eye gaze and facial expression changing too.",
    when: "Quoting or acting out another person, showing contrast between two ideas, or showing the viewpoint of different characters in a story.",
  },
];

export const GRAMMAR_FEATURES: { title: string; summary: string; example: string }[] = [
  {
    title: "Topic-comment (topicalization)",
    summary:
      "ASL often names the topic first, then comments on it. The topic is marked with raised eyebrows. This is a common pattern, not the only one.",
    example: "PIZZA, ME LIKE. (As for pizza, I like it.)",
  },
  {
    title: "Time first",
    summary:
      "The timeframe usually opens the sentence, so the verb does not need a tense ending. A time sign stays in effect until a new one replaces it.",
    example: "YESTERDAY ME GO STORE. (I went to the store yesterday.)",
  },
  {
    title: "Timeline in space",
    summary:
      "Time is often shown along a line through the signing space: the past is behind or beside the body, the present near the body, and the future out in front.",
    example: "TOMORROW (forward) / YESTERDAY (back). (Future and past are shown by direction.)",
  },
  {
    title: "WH-question placement",
    summary:
      "WH signs commonly go at the end of the question (or both ends), with lowered, furrowed brows. Researchers still discuss the exact structure, so treat this as a strong tendency.",
    example: "YOUR NAME WHAT? (What is your name?)",
  },
  {
    title: "Yes/no questions",
    summary:
      "Word order does not change. Raised brows, a forward head tilt, and holding the last sign mark the question.",
    example: "YOU DEAF? [brows up] (Are you Deaf?)",
  },
  {
    title: "Negation",
    summary:
      "A headshake runs across the negated phrase. NOT or a negative sign often follows the verb. Some signs have built-in negative forms (DON'T-KNOW, DON'T-WANT).",
    example: "ME UNDERSTAND NOT. [headshake] (I do not understand.)",
  },
  {
    title: "Classifiers (CL:1, CL:3, CL:B...)",
    summary:
      "Handshapes that stand for a class of things and show movement, location, size, or shape. Examples: CL:1 for a person upright, CL:3 for a vehicle, CL:B for a flat surface, CL:C for the shape of a held object.",
    example: "CAR CL:3(drive up a hill). (A car drives up a hill.)",
  },
  {
    title: "Signing space and indexing",
    summary:
      "Signers set people and things at spots in space by pointing (IX) and then refer back to the spot, which works like a pronoun. Eye gaze and body position support it.",
    example: "MOTHER IX-a, FATHER IX-b. IX-a TELL-b. (Mother tells father.)",
  },
  {
    title: "Directional (agreement) verbs",
    summary:
      "Verbs such as GIVE, HELP, ASK, TELL and SHOW move from the doer toward the receiver, so the direction of movement says who did what to whom. Pronouns are often not needed.",
    example: "YOU-HELP-ME. (You help me.) / ME-GIVE-YOU. (I give you.)",
  },
  {
    title: "Aspect and inflection by movement",
    summary:
      "Changing how a sign moves adds meaning: repeating it, making it slow and circular, or holding it can show repeated, continuous, or ongoing action.",
    example: "ME STUDY[continuous] ALL-NIGHT. (I studied for a long time, all night.)",
  },
  {
    title: "Plurals by repetition or quantifiers",
    summary:
      "Many nouns are made plural by repeating the sign across space, or by adding a number or a quantifier such as MANY. Not every noun can be repeated, so a quantifier is the safer choice.",
    example: "BOOK++ / MANY BOOK / THREE BOOK. (Books / many books / three books.)",
  },
  {
    title: "Fingerspelling and lexicalized fingerspelling",
    summary:
      "The manual alphabet is used for names, places, and words with no sign. Some frequent words became signs with a distinctive shape and movement, called lexicalized fingerspelling (marked with # in glosses).",
    example: "MY NAME F-A-T-I-M-A. / #JOB, #BACK, #SALE. (Fingerspelled name; examples of lexicalized signs.)",
  },
  {
    title: "Name signs",
    summary:
      "A name sign is a gift from the Deaf community, given by a Deaf person (often a family member or a friend), and it is not chosen by the person. Hearing learners fingerspell their name until they receive one.",
    example: "MY NAME F-A-T-I-M-A. MY NAME-SIGN [given by a Deaf friend].",
  },
  {
    title: "Role shift (constructed action)",
    summary:
      "The signer shifts body position, gaze, and expression to quote or act as another person, so one signer can show a whole conversation.",
    example: "MOTHER SAY: [role: mother] YOU CLEAN ROOM NOW! [role: me] ME BUSY. (Mom said, \"Clean your room now!\" I said, \"I am busy.\")",
  },
  {
    title: "Rhetorical questions",
    summary:
      "The signer asks a question and answers it right away. The question part is marked with raised brows. It is used to explain, set up, or draw attention.",
    example: "ME LATE WHY? BUS BREAK-DOWN. (I am late because the bus broke down.)",
  },
  {
    title: "Conditionals",
    summary:
      "The IF-clause (or the condition itself) is marked with raised eyebrows and a head tilt, followed by a pause and the result clause.",
    example: "[brows up] RAIN, PICNIC CANCEL. (If it rains, the picnic is cancelled.)",
  },
];

export const CULTURE_TIPS: { category: string; tips: string[] }[] = [
  {
    category: "Getting attention",
    tips: [
      "Tap the person lightly on the shoulder or upper arm.",
      "Wave your hand in their line of sight, not too close to their face.",
      "Flick the lights on and off once or twice in a private room, which is a common way to get a room's attention.",
      "Stomp on the floor or tap a table so they can feel the vibration.",
      "Ask a person nearby to wave or tap for you. Do not grab, throw things, or pull on the person.",
    ],
  },
  {
    category: "Eye contact and conversation",
    tips: [
      "Keep eye contact. Looking away can signal you are not engaged, because the face carries grammar.",
      "If you must look away (to write something down or take a call), say so with a gesture or a note first.",
      "Talk to the Deaf person, not to the interpreter. Say \"I\" and \"you\" as if there were no interpreter.",
      "Stand beside the interpreter so the Deaf person can see both of you. Allow a short pause, because a Deaf person cannot watch an interpreter and a document at the same time.",
      "Conversations are visual, so check there is good light and clear line of sight.",
    ],
  },
  {
    category: "Words to use and avoid",
    tips: [
      "\"Deaf\" with a capital D often refers to people who share the language (ASL) and culture. Lowercase \"deaf\" often refers to the audiological condition. Many people use \"deaf\" for both. Follow the term a person uses for themselves.",
      "The NAD uses \"deaf and hard of hearing\" for the broader community.",
      "Avoid \"hearing impaired\". Many Deaf and hard of hearing people dislike it because it focuses on what is missing.",
      "Avoid \"deaf-mute\" and \"deaf and dumb\". They are offensive and inaccurate: Deaf people can communicate fully, and many use their voice.",
      "\"Hearing\" is the neutral word Deaf people use for people who are not deaf.",
    ],
  },
  {
    category: "Face-to-face communication",
    tips: [
      "Face the person, with the light on your face and not behind you (a backlight puts your face in shadow).",
      "Do not cover your mouth, chew gum, or turn away while you talk.",
      "Speak at a natural pace. Do not shout or exaggerate your mouth movements, because this distorts lip shapes and makes lipreading harder.",
      "Lipreading catches only a fraction of speech. Many sounds look alike on the lips, so do not expect it to work reliably.",
      "Do not pretend to understand, and do not nod along if you did not follow. Ask to repeat, write it, or use a phone.",
      "Ask what works: ASL, written English, an interpreter, CART (real-time captioning), a speech-to-text app, or a mix. Keep written English simple, because for many Deaf people ASL is the first language and English is the second.",
      "Pen and paper, text messages, and typing on a phone are all fine. Gestures help, but do not make up signs.",
    ],
  },
  {
    category: "Directness and etiquette",
    tips: [
      "Deaf culture values directness and clarity. Comments that seem blunt to hearing people (about weight, a haircut, or a delay) are often just honest and not rude.",
      "Share information openly, and be specific about plans, times, and places.",
      "Goodbyes can take a long time. Conversations often continue at the door, and leaving quickly can feel abrupt.",
      "Introductions often include where you are from, which school you attended, and who you know, because the community is close-knit.",
      "Name signs are given by the Deaf community and are not self-assigned. Do not make up your own name sign. Fingerspell your name until someone gives you one.",
    ],
  },
  {
    category: "Access and legal rights",
    tips: [
      "Under the ADA, businesses, government offices, and healthcare providers must provide effective communication. That can include qualified sign language interpreters, especially in medical, legal, and education settings.",
      "Family members and children should not be asked to interpret for serious matters. It risks mistakes, a breach of privacy, and puts a heavy burden on a child. Use a qualified interpreter instead.",
      "VRS (Video Relay Service) lets a Deaf signer make phone calls through a video interpreter who speaks for them. VRI (Video Remote Interpreting) provides an interpreter by video screen at an appointment. VRI needs a good connection and is not right for every situation.",
      "Turn on captions for videos and meetings. Use text, email, or chat as a default option for phone calls.",
      "Ask in advance for the interpreter, captioning, or whatever the person asked for. Do not make them argue for access.",
    ],
  },
  {
    category: "Not every deaf person is the same",
    tips: [
      "Not every deaf person signs, and not every deaf person lipreads. Some speak, some use hearing aids or cochlear implants, and some use a mix of tools.",
      "Not everyone who is deaf identifies with Deaf culture. The Deaf community also includes hearing people who share ASL and culture, such as CODAs (children of Deaf adults) and many interpreters.",
      "Do not assume. Ask a polite, short question about how the person prefers to communicate.",
    ],
  },
  {
    category: "History and community",
    tips: [
      "ASL grew out of sign languages used in the US and French Sign Language (LSF) brought by Laurent Clerc, when the American School for the Deaf opened in Hartford in 1817. Linguists have studied ASL as a full language since the work of William Stokoe in 1960.",
      "In 1880, an international congress of educators for the Deaf in Milan, Italy, endorsed oral-only teaching. Sign language was pushed out of many classrooms for decades.",
      "Gallaudet University in Washington, DC, founded in 1864, is the leading university for Deaf and hard of hearing students.",
      "In March 1988, Gallaudet students and alumni protested the appointment of a hearing president at the \"Deaf President Now\" protest. After a week, I. King Jordan became its first Deaf president.",
      "Black ASL is a distinct variety that developed in segregated Deaf schools in the US South. It has its own signs, rhythm, and use of space. Do not treat it as \"incorrect\" ASL.",
      "Support Deaf-owned businesses, Deaf-led organizations, and Deaf-run events. Deaf clubs, schools, and sports are central to the community.",
    ],
  },
  {
    category: "Learning ASL",
    tips: [
      "Learn from Deaf teachers and at Deaf events whenever you can. Apps and videos help, but they cannot give you feedback.",
      "ASL is not English on the hands. It has its own grammar, and word-for-word sign translation of English sentences is not ASL (that is closer to a signed English system).",
      "Sign languages are not universal. Every country, and sometimes region, has its own, such as LSQ (Quebec), LSM (Mexico) or BSL (Britain).",
      "ASL is historically closer to LSF (French Sign Language) than to BSL, because of its French roots. BSL belongs to a different family.",
      "Practise your face as well as your hands: facial grammar is part of the grammar, not decoration.",
      "Ask for corrections, and be patient with yourself. Never perform ASL as a party trick or for photos without permission.",
    ],
  },
];

export const SOURCES: { label: string; url: string }[] = [
  {
    label: "National Association of the Deaf (NAD): American Sign Language",
    url: "https://www.nad.org/resources/american-sign-language/",
  },
  {
    label: "Gallaudet University Museum: The Deaf President Now (DPN) protest",
    url: "https://gallaudet.edu/museum/the-deaf-president-now-dpn-protest/",
  },
  {
    label: "Lifeprint (Bill Vicars): ASL linguistics",
    url: "https://www.lifeprint.com/linguistics/",
  },
  {
    label: "Boston University ASLLRP: non-manual signals in ASL",
    url: "https://www.bu.edu/asllrp/av/NM",
  },
  {
    label: "Purdue University dissertation: WH-questions in American Sign Language",
    url: "https://docs.lib.purdue.edu/dissertations/AAI1479959",
  },
  {
    label: "Germanna Community College: ASL grammar guide (PDF)",
    url: "https://germanna.edu/sites/default/files/2023-07/ASL%20Grammar%20Guide%20%28edit%207-24-23%29.pdf",
  },
  {
    label: "DCMP: The Deaf Community (PDF)",
    url: "https://dcmp.org/learn/static-assets/543_deaf-community.pdf",
  },
  {
    label: "Wesleyan University: Basic facts on ASL and Deaf culture",
    url: "https://www.wesleyan.edu/cgs/languages_at_wes/hosted_programs/ASL/facts.html",
  },
];
