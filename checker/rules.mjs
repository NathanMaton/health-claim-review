// Rule-based claim extraction, PubMed query building, rating and rewording.
// Used when no LLM is configured, and as the safety net for LLM output.

const topics = [
  [/\bheart rate variability\b|\bhrv\b/i, '"heart rate variability"'],
  [/\bresting heart rate\b|\bheart rate\b|\bpulse\b/i, '"heart rate"'],
  [/\bblood pressure\b|\bhypertension\b/i, '"blood pressure"'],
  [/\bspo2\b|\bblood oxygen\b|\boxygen saturation\b/i, '"oxygen saturation"'],
  [/\bafib\b|\batrial fibrillation\b|\barrhythmi/i, '"atrial fibrillation"'],
  [/\bsleep apnea\b|\bapnoea\b|\bsnor/i, '"sleep apnea"'],
  [/\bdeep sleep\b|\bslow[- ]wave\b/i, '"slow-wave sleep"'],
  [/\brem\b/i, '"REM sleep"'],
  [/\bsleep stag/i, '"sleep stages"'],
  [/\binsomnia\b/i, 'insomnia'],
  [/\bsleep\b|\basleep\b/i, 'sleep'],
  [/\bcircadian\b|\bjet lag\b/i, '"circadian rhythm"'],
  [/\bbody temperature\b|\bskin temperature\b|\btemperature\b/i, '(temperature OR thermoregulation)'],
  [/\bglucose\b|\bblood sugar\b|\bcgm\b|\bglycemic\b/i, '(glucose OR glycemic)'],
  [/\bdiabet/i, 'diabetes'],
  [/\bmetabolic flexibility\b|\bfat burn|\bfat oxidation\b|\brespiratory (exchange|quotient)\b|\brq\b/i, '("fat oxidation" OR "respiratory quotient")'],
  [/\bmetabolism\b|\bmetabolic\b/i, 'metabolism'],
  [/\bweight\b|\bfat loss\b|\bbody fat\b|\bobesity\b/i, '("weight loss" OR "body fat")'],
  [/\bcalori/i, '"energy expenditure"'],
  [/\bvo2\s?max\b|\bcardio(respiratory)? fitness\b/i, '"VO2max"'],
  [/\brecovery\b|\bstrain\b|\bovertraining\b/i, '(recovery OR overtraining) AND athletes'],
  [/\bstress\b|\bcortisol\b/i, '(stress OR cortisol)'],
  [/\banxiety\b/i, 'anxiety'],
  [/\bdepression\b|\bmood\b/i, '(depression OR mood)'],
  [/\bfocus\b|\bcognit|\bmemory\b|\bbrain\b/i, '(cognition OR "cognitive performance")'],
  [/\benergy levels?\b|\bfatigue\b/i, 'fatigue'],
  [/\binflammation\b|\binflammatory\b/i, 'inflammation'],
  [/\bimmun/i, '"immune function"'],
  [/\blongevity\b|\blifespan\b|\baging\b|\bbiological age\b/i, '(longevity OR aging)'],
  [/\bmenstrual\b|\bovulation\b|\bfertil|\bperiod\b|\bcycle\b/i, '(ovulation OR "menstrual cycle")'],
  [/\bmenopaus/i, 'menopause'],
  [/\bhydration\b|\bdehydrat/i, 'hydration'],
  [/\bbreath(ing|work)?\b|\brespirat/i, '(breathing OR respiration)'],
  [/\bsteps?\b|\bactivity\b|\bexercise\b|\bworkouts?\b/i, '("physical activity" OR exercise)'],
  [/\bpain\b/i, 'pain'],
  [/\bgut\b|\bmicrobiome\b|\bdigest/i, '(microbiome OR digestion)'],
];

const devices = [
  [/\bring\b/i, '(ring OR wearable)'],
  [/\bwatch\b|\bwrist/i, '(wrist OR wearable OR smartwatch)'],
  [/\bbreath analy|\bbreath sensor|\bbreath\b.*\bdevice|\bco2\b/i, '("breath analysis" OR "exhaled CO2" OR "respiratory quotient")'],
  [/\bmattress\b|\bbed\b|\bpod\b/i, '(bed OR mattress OR "bed-based")'],
  [/\bpatch\b|\bsensor\b|\bwearable\b|\bdevice\b|\bband\b|\bstrap\b|\btracker\b|\bapp\b/i, '(wearable OR "wearable device" OR sensor)'],
];

const interventions = [
  [/\bcool(ing)?\b|\btemperature\b|\bthermal\b/i, '(temperature OR cooling OR "bed climate")'],
  [/\blight\b/i, '("light exposure" OR "light therapy")'],
  [/\bbreath(ing|work)\b/i, '("breathing exercise" OR "slow breathing")'],
  [/\bdiet\b|\bnutrition\b|\bcarb|\bmeal|\bfood\b|\bfasting\b/i, '(diet OR nutrition)'],
  [/\bsupplement|\bmagnesium\b|\bmelatonin\b|\bcreatine\b|\bprotein\b/i, '(supplement OR supplementation)'],
  [/\bcoach(ing)?\b|\bpersonali[sz]ed\b|\bfeedback\b|\binsights?\b|\brecommendations?\b/i, '("personalized feedback" OR "digital health intervention" OR "self-monitoring")'],
  [/\bsound\b|\bnoise\b|\baudio\b/i, '("acoustic stimulation" OR "pink noise")'],
  [/\bvibrat/i, 'vibration'],
];

const measurementVerb = /\b(track|tracks|tracking|measure|measures|measuring|monitor|monitors|monitoring|detect|detects|detecting|estimate|estimates|sense|senses|captures?|reads?|accura(te|cy)|validated|scores?)\b/i;
const effectVerb = /\b(improv\w*|reduc\w*|boost\w*|increas\w*|lower\w*|enhanc\w*|optimi[sz]\w*|help\w*|support\w*|burn\w*|lose|loss|better|faster|deeper|fall asleep|wake up|feel|transform\w*|unlock\w*|balance\w*|restor\w*|fuel\w*|maximi[sz]\w*|extend\w*|slow\w* (down )?aging|reverse\w*)\b/i;
const diseaseVerb = /\b(diagnos\w*|treat\w*|cure\w*|prevent\w*|heal\w*|manag\w* (your )?(diabetes|hypertension|apnea|depression|anxiety|insomnia))\b/i;
const diseaseWord = /\b(diabetes|prediabetes|apnea|afib|atrial fibrillation|hypertension|cancer|depression|insomnia|covid|disease|disorder|illness|infection|heart attack|stroke)\b/i;

const overreachPatterns = [
  [/\bclinically[- ]proven\b|\bscientifically[- ]proven\b|\bproven\b/i, 'Says “proven”; studies rarely prove a product claim.'],
  [/\bguarantee\w*\b|\balways\b|\bnever\b|\b100\s?%/i, 'Uses absolute language.'],
  [/\b\d+(\.\d+)?\s?(%|percent|x\b|times)/i, 'States a number that should match a cited study of this product.'],
  [/\bmedical[- ]grade\b|\bclinical[- ]grade\b|\bhospital[- ]grade\b|\blab[- ]grade\b/i, 'Says “medical/clinical grade” without a named validation study.'],
  [/\bbefore (you|symptoms)\b|\bearly warning\b|\bpredict\w*\b/i, 'Claims prediction or early detection, which needs prospective studies.'],
  [/\b#1\b|\bmost accurate\b|\bbest\b|\bonly\b|\bworld[’']s first\b|\bfirst[- ]ever\b|\bfirst\b.*\bdevice\b/i, 'Makes a comparative, superlative or “first” claim.'],
  [/\bscientifically validated\b|\bclinically validated\b|\bvalidated\b/i, 'Says “validated”; cite the validation study and what it compared against.'],
  [/\baccurate(ly)?\b|\bprecise(ly)?\b/i, 'Claims accuracy; state the reference method and error from a named study.'],
  [/\b(cellular|mitochondrial|molecular|hormonal) level\b/i, 'Claims a biological level of measurement the device does not directly observe.'],
  [/\b(doctors?|researchers?|experts?|scientists?)\b.*\brecommend\w*\b/i, 'Says doctors or researchers recommend it, without naming them or a study.'],
  [/\b(tells|reveals|shows) (you )?(whether|what|if|your)\b/i, 'Presents an estimate as a definite reading.'],
  [/\bkey (marker|indicator|sign)\b|\bhealthy aging\b|\blongevity\b|\blonger lives\b|\blive longer\b|\bdisease prevention\b/i, 'Links the measure to long-term health outcomes, which needs outcome studies.'],
  [/\b(lost|gained|dropped)\b.*\d/i, 'Reports an individual result as if typical.'],
  [/\bdoctor[- ]recommended\b|\bscientists? agree\b|\bbacked by science\b|\bscience[- ]backed\b|\bresearch[- ]backed\b/i, 'Cites “science” or doctors in general rather than specific studies.'],
];

export function splitSentences(text) {
  return text
    .split(/\n+/)
    .flatMap(line => line.split(/(?<=[.!?])\s+(?=[A-Z“"0-9])/))
    .map(sentence => sentence.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function matches(list, text) {
  return list.filter(([pattern]) => pattern.test(text)).map(([, term]) => term);
}

export function classifyClaim(text) {
  if (diseaseVerb.test(text) && diseaseWord.test(text)) return 'disease';
  if (diseaseWord.test(text) && /\b(detect|screen|alert|identif|warn|predict|risk)\w*/i.test(text)) return 'disease';
  if (effectVerb.test(text) && !/^\s*(track|measure|monitor)/i.test(text)) return 'effect';
  if (measurementVerb.test(text)) return 'measurement';
  return 'effect';
}

export function overreach(text) {
  return overreachPatterns.filter(([pattern]) => pattern.test(text)).map(([, note]) => note);
}

export function isHealthClaim(sentence) {
  const words = sentence.split(/\s+/).length;
  if (words < 4 || words > 60) return false;
  if (/^(©|copyright|privacy|terms|cookie|shop|cart|sign in|log in|subscribe|menu|free shipping|\$)/i.test(sentence)) return false;
  if (/^(and|or|but|to|with|for|of|by)\b/i.test(sentence) || /^[a-z]/.test(sentence)) return false;
  if (/\s[|–-]\s[A-Z][\w ]{1,30}$/.test(sentence)) return false;
  if (/^[“"]|[”"]$/.test(sentence) || /\?$/.test(sentence)) return false;
  if (/\$\d|\b(sign up|discount|% off|promo|coupon)\b/i.test(sentence)) return false;
  if (/\b(cookies?|newsletter|shipping|returns? policy|checkout|financing|affirm|klarna|warranty)\b/i.test(sentence)) return false;
  if (!matches(topics, sentence).length) return false;
  return measurementVerb.test(sentence) || effectVerb.test(sentence) || diseaseVerb.test(sentence) || overreach(sentence).length > 0;
}

function similarity(a, b) {
  const shared = [...a].filter(word => b.has(word)).length;
  return shared / Math.min(a.size, b.size);
}

export function extractClaimsByRules(text, { max = 20 } = {}) {
  const seen = new Set();
  const claims = [];
  for (const sentence of splitSentences(text)) {
    if (!isHealthClaim(sentence)) continue;
    const words = new Set(sentence.toLowerCase().match(/[a-z0-9]+/g));
    if ([...seen].some(other => similarity(words, other) >= 0.5)) continue;
    seen.add(words);
    claims.push({ text: sentence, kind: classifyClaim(sentence), query: buildQuery(sentence) });
    if (claims.length >= max) break;
  }
  return claims;
}

export function buildQuery(text, kind = classifyClaim(text)) {
  const outcome = matches(topics, text).slice(0, 2);
  const outcomeTerm = outcome.length > 1 ? `(${outcome.join(' OR ')})` : outcome[0] ?? '';
  if (!outcomeTerm) return '';
  if (kind === 'measurement' || (kind === 'disease' && /\b(detect|screen|alert|identif|warn|predict)/i.test(text))) {
    const device = matches(devices, text)[0] ?? '(wearable OR "wearable device")';
    return `${outcomeTerm} AND ${device} AND (validation OR accuracy OR "validation study")`;
  }
  const intervention = matches(interventions, text)[0];
  if (intervention) return `${outcomeTerm} AND ${intervention}`;
  const device = matches(devices, text)[0];
  return device ? `${outcomeTerm} AND ${device}` : outcomeTerm;
}

export function rateByRules(claim, evidence) {
  const flags = overreach(claim.text);
  const { total = 0, highQuality = 0 } = evidence ?? {};
  let rating;
  let reason;
  if (claim.kind === 'disease') {
    rating = highQuality >= 3 ? 'weak' : 'unsupported';
    reason = highQuality >= 3
      ? `There is research on the condition (${highQuality} reviews or trials), but a claim about a disease needs clinical studies of this specific product.`
      : 'A claim about a disease needs clinical studies of this specific product; the search found too little research to support it.';
  } else if (claim.kind === 'measurement') {
    if (total >= 20 && !flags.length) { rating = 'supported'; reason = `Validation research for this kind of measurement is well established (${total} PubMed results). Keep the product's own validation data on file.`; }
    else if (total >= 1) { rating = 'weak'; reason = `Some validation research exists (${total} PubMed results), but the wording goes further than the studies show.`; }
    else { rating = 'unsupported'; reason = 'No validation studies were found for this measurement.'; }
  } else {
    if (highQuality >= 3 && !flags.length) { rating = 'supported'; reason = `${highQuality} systematic reviews or randomized trials study this effect.`; }
    else if (highQuality >= 1 || total >= 10) { rating = 'weak'; reason = `Related research exists (${highQuality} reviews or trials, ${total} total results), but it does not show this product causes the stated effect.`; }
    else { rating = 'unsupported'; reason = `The search found ${total} related studies and no reviews or trials supporting this effect.`; }
  }
  if (rating === 'supported' && flags.length) rating = 'weak';
  return { rating, reason, flags };
}

const replacements = [
  [/\b(the )?world[’']s first\b/gi, 'a'],
  [/\b(clinically|scientifically)[- ](proven|validated) to\b/gi, 'designed to'],
  [/\b(clinically|scientifically)[- ](proven|validated)\b/gi, 'research-informed'],
  [/\b(proven|guaranteed?) to\b/gi, 'designed to'],
  [/\b(medical|clinical|hospital|lab)[- ]grade\b/gi, 'high-quality'],
  [/\b(science|research)[- ]backed\b|\bbacked by science\b/gi, 'research-informed'],
  [/\b(accurately|precisely) /gi, ''],
  [/\bat the (cellular|mitochondrial|molecular) level\b|\bon a (cellular|mitochondrial|molecular) level\b/gi, 'through your breath'],
  [/\b(leading )?(doctors|researchers|experts|scientists)( and (doctors|researchers|experts|scientists))? recommend\b/gi, 'some clinicians suggest'],
  [/\b(tells|reveals|shows) (you )?(whether|if)\b/gi, 'estimates whether'],
  [/\b(tells|reveals|shows) (you )?(what|your)\b/gi, 'gives an estimate of $3'],
  [/\b(a )?key (marker|indicator|sign) of healthy aging\b/gi, 'a measure researchers study in relation to aging'],
  [/\bcan be critical for disease prevention and helps with\b/gi, 'may be linked to'],
  [/\bcan be critical for disease prevention and\b/gi, 'may be linked to'],
  [/,? and (even )?longevity\b|,? and live (happier and )?longer lives\b/gi, ''],
  [/\bdiagnoses?\b/gi, 'flags patterns to discuss with a doctor about'],
  [/\b(cures?|treats?|heals?)\b/gi, 'is designed to support'],
  [/\bprevents?\b/gi, 'is designed to help you manage'],
  [/\bdetects?\b/gi, 'tracks signals associated with'],
  [/\bpredicts?\b/gi, 'shows trends in'],
  [/\bto (improve|boost|enhance|optimi[sz]e|maximi[sz]e)\b/gi, 'to support'],
  [/\b(improve|boost|enhance|optimi[sz]e|maximi[sz]e) (their|your)\b/gi, 'support $2'],
  [/\b(improves?|boosts?|enhances?|optimi[sz]es?|maximi[sz]es?)\b/gi, 'may help support'],
  [/\b(reduces?|lowers?)\b/gi, 'may help with'],
  [/\bbefore you (feel|notice) it\b/gi, 'over time'],
  [/\b(always|never)\b/gi, 'often'],
  [/\b(the )?(#1|most accurate|best)\b/gi, 'a'],
];

export function rewriteByRules(text) {
  if (/\b(lost|gained|dropped|went from)\b.*\d/i.test(text)) return `${text.replace(/[.!]$/, '')} (one customer’s experience; individual results vary).`;
  let rewrite = text;
  for (const [pattern, replacement] of replacements) rewrite = rewrite.replace(pattern, replacement);
  rewrite = rewrite
    .replace(/\b(up to |by |over )?\d+(\.\d+)?\s?(%|percent|x\b|times)( more| less| better| faster)?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,!?])/g, '$1')
    .replace(/\ba ([aeiou])/gi, 'an $1')
    .trim()
    .replace(/^./, first => first.toUpperCase());
  if (rewrite === text) rewrite = `${text.replace(/[.!]$/, '')}, based on early research; results vary by person.`;
  return rewrite;
}
