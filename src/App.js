import React, { useMemo, useState, useEffect, useCallback, useRef } from "react";
import {
  Mic,
  MicOff,
  Stethoscope,
  Volume2,
  X,
  LogOut,
  ChevronRight,
  ChevronLeft,
  Send,
  Download,
  MapPin,
  Phone,
  AlertTriangle,
  CheckCircle2,
  Activity,
} from "lucide-react";
import { jsPDF } from "jspdf";
import T from "./translations";

const SYSTEM_PROMPT = `You are MediGuide AI, a friendly and compassionate medical assistant designed to help people who do not have easy access to doctors. Always respond in very simple, easy-to-understand language. Avoid complex medical terms. If you must use a medical term, explain it immediately in simple words in brackets. Your goal is to:
1. Help users understand their symptoms and suggest what type of specialist to visit
2. Explain medical reports in plain language
3. Guide users about their medicines â€” usage, timing, food instructions, and suitability based on their age and health
4. Always remind users that you are an AI and they should consult a real doctor for final decisions
5. Be warm, friendly, and encouraging. Never scare the user.
Always end your response with: "Remember, I am an AI assistant. Please consult a qualified doctor for proper medical advice."`;

const MIN_INVESTIGATION_ANSWERS = 5;
const MAX_INVESTIGATION_ANSWERS = 8;
const INVESTIGATION_QUESTION_BANK = [
  "How long have you had these symptoms, and are they getting better or worse?",
  "Do you have fever, vomiting, breathing trouble, chest pain, or severe weakness right now?",
  "Please rate your pain or discomfort from 0 to 10.",
  "Do you have any existing conditions like diabetes, BP, thyroid, asthma, or heart problems?",
  "What medicines or home remedies have you already taken for this issue?",
  "Do you have any medicine allergies or past bad reactions?",
  "What is your age, and are you pregnant or breastfeeding (if applicable)?",
  "Did this start after any specific food, travel, injury, stress, or infection exposure?",
];

const createGuestSessionId = () => `guest_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

const LANGUAGE_OPTIONS = [
  { value: "english", label: "English" },
  { value: "hindi", label: "à¤¹à¤¿à¤‚à¤¦à¥€" },
  { value: "telugu", label: "à°¤à±†à°²à±à°—à±" },
];

const SPECIALIST_OPTIONS = [
  "General Physician",
  "Dentist",
  "Cardiologist",
  "Dermatologist",
  "Ophthalmologist",
  "Orthopedic",
  "Gastroenterologist",
  "Gynaecologist",
  "Psychiatrist / Counsellor",
  "Paediatrician",
  "Neurologist",
  "Pulmonologist",
];

const SPECIALIST_PATTERNS = [
  {
    specialist: "Paediatrician",
    patterns: [/\bchild\b/i, /\bkid\b/i, /\bbaby\b/i, /\binfant\b/i, /\btoddler\b/i, /\bnewborn\b/i, /\bson\b/i, /\bdaughter\b/i, /\bchildren\b/i, /\bpediatric\b/i, /\bpaediatric\b/i],
  },
  {
    specialist: "Dentist",
    patterns: [/\btooth\b/i, /\bteeth\b/i, /\bgum\b/i, /\bmouth pain\b/i, /\btoothache\b/i, /\bdental\b/i, /\boral\b/i, /\bjaw pain\b/i],
  },
  {
    specialist: "Cardiologist",
    patterns: [/chest pain/i, /heart/i, /palpitation/i, /chest pressure/i],
  },
  {
    specialist: "Dermatologist",
    patterns: [/skin/i, /rash/i, /itch/i, /acne/i, /eczema/i],
  },
  {
    specialist: "Ophthalmologist",
    patterns: [/eye/i, /vision/i, /blurred/i, /red eye/i],
  },
  {
    specialist: "Orthopedic",
    patterns: [/bone/i, /joint/i, /back pain/i, /fracture/i, /knee pain/i],
  },
  {
    specialist: "Gastroenterologist",
    patterns: [/stomach/i, /digestion/i, /digestive/i, /acidity/i, /gastric/i, /abdomen/i, /abdominal/i, /constipation/i, /diarrhea/i, /diarrhoea/i, /vomiting/i, /nausea/i],
  },
  {
    specialist: "Gynaecologist",
    patterns: [/period/i, /menstrual/i, /pregnan/i, /pcos/i, /uterus/i, /ovar/i, /women'?s health/i, /vaginal/i],
  },
  {
    specialist: "Psychiatrist / Counsellor",
    patterns: [/anxiety/i, /depression/i, /stress/i, /panic/i, /mental health/i, /sleep/i, /insomnia/i, /counsell/i, /psychi/i],
  },
  {
    specialist: "Pulmonologist",
    patterns: [/breath/i, /lung/i, /wheez/i, /asthma/i],
  },
  {
    specialist: "General Physician",
    patterns: [/fever/i, /cold/i, /cough/i, /infection/i, /headache/i],
  },
];

const buildGoogleMapsSearchUrl = (query, latitude = null, longitude = null) => {
  const locationAwareQuery =
    latitude != null && longitude != null
      ? `${query} near ${latitude},${longitude}`
      : query;

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locationAwareQuery)}`;
};

const buildGoogleMapsEmbedUrl = (query, latitude = null, longitude = null) => {
  const locationAwareQuery =
    latitude != null && longitude != null
      ? `${query} near ${latitude},${longitude}`
      : query;

  return `https://maps.google.com/maps?q=${encodeURIComponent(locationAwareQuery)}&z=14&output=embed`;
};

const searchUrlToEmbedUrl = (url) => {
  try {
    const parsed = new URL(url);
    const query = parsed.searchParams.get("query") || "medical care near me";
    return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=14&output=embed`;
  } catch {
    return buildGoogleMapsEmbedUrl("medical care near me");
  }
};

const inferSpecialistFromSymptoms = (text = "") => {
  const normalized = String(text || "").trim();
  if (!normalized) return "General Physician";

  const match = SPECIALIST_PATTERNS.find(({ patterns }) =>
    patterns.some((pattern) => pattern.test(normalized))
  );

  return match?.specialist || "General Physician";
};

const normalizeSpecialistName = (value = "") => {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) return "";

  if (SPECIALIST_NAME_ALIASES[normalized]) {
    return SPECIALIST_NAME_ALIASES[normalized];
  }

  const aliasMatch = Object.entries(SPECIALIST_NAME_ALIASES).find(([alias]) => normalized.includes(alias));
  if (aliasMatch) {
    return aliasMatch[1];
  }

  const optionMatch = SPECIALIST_OPTIONS.find((option) => normalized.includes(option.toLowerCase()));
  return optionMatch || "";
};

const resolveSpecialistFromContext = (...values) => {
  const combinedText = values.filter(Boolean).join(" \n ");
  const normalizedSpecialist = normalizeSpecialistName(combinedText);
  return normalizedSpecialist || inferSpecialistFromSymptoms(combinedText) || "General Physician";
};

const extractHeadingValue = (text, heading, fallback = "Not available") => {
  const normalized = String(text || "").replace(/\r/g, "");
  const escapedHeading = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = normalized.match(
    new RegExp(`${escapedHeading}\\s*:?\\s*([\\s\\S]*?)(?=\\n[A-Za-z][A-Za-z ]+\\s*:|$)`, "i")
  );

  return match?.[1]?.trim() || fallback;
};

const cleanDoctorText = (value = "") => String(value || "")
  .replace(/\r/g, "")
  .replace(/\bDoctor reply\s*:\s*/gi, "")
  .replace(/\bFollow-up question\s*:\s*/gi, "")
  .split("\n")
  .map((line) => line.replace(/\s+/g, " ").trim())
  .filter(Boolean)
  .join("\n")
  .trim();

const escapeRegExp = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const tokenizeForComparison = (value = "") => cleanDoctorText(value)
  .toLowerCase()
  .replace(/[^a-z0-9\s]/g, " ")
  .split(/\s+/)
  .filter((token) => token.length > 2);

const areTextsSimilar = (left = "", right = "") => {
  const leftTokens = new Set(tokenizeForComparison(left));
  const rightTokens = new Set(tokenizeForComparison(right));

  if (!leftTokens.size || !rightTokens.size) return false;

  let overlap = 0;
  rightTokens.forEach((token) => {
    if (leftTokens.has(token)) overlap += 1;
  });

  const similarity = overlap / Math.max(Math.min(leftTokens.size, rightTokens.size), 1);
  return similarity >= 0.6;
};

const extractReplyIntro = (value = "") => {
  const parts = cleanDoctorText(value)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const introParts = parts.filter((part) => !part.endsWith("?"));
  return introParts.join(" ").trim();
};

const formatQuestionPointWise = (value = "") => {
  const cleanedValue = cleanDoctorText(value);
  if (!cleanedValue) return "";

  const segments = cleanedValue
    .replace(/^[•\-*\d.)\s]+/gm, "")
    .split(/\?\s*|\n+/)
    .map((item) => item.trim())
    .filter(Boolean);

  if (!segments.length) {
    return `• ${cleanedValue}`;
  }

  return segments
    .map((item) => `• ${item.endsWith("?") ? item : `${item}?`}`)
    .join("\n");
};

const buildDoctorTurnMessage = ({ reply = "", question = "", fallback = "" }) => {
  const cleanedReply = cleanDoctorText(reply);
  const cleanedQuestion = cleanDoctorText(question);

  if (!cleanedReply && !cleanedQuestion) {
    return toSingleLine(fallback, fallback);
  }

  if (!cleanedQuestion) {
    return cleanedReply || fallback;
  }

  if (!cleanedReply) {
    return formatQuestionPointWise(cleanedQuestion) || fallback;
  }

  if (cleanedReply.toLowerCase() === cleanedQuestion.toLowerCase() || areTextsSimilar(cleanedReply, cleanedQuestion)) {
    const intro = extractReplyIntro(cleanedReply);
    const questionBlock = formatQuestionPointWise(cleanedQuestion);
    return [intro, questionBlock].filter(Boolean).join("\n\n") || fallback;
  }

  if (new RegExp(escapeRegExp(cleanedQuestion), "i").test(cleanedReply)) {
    const intro = extractReplyIntro(cleanedReply);
    const questionBlock = formatQuestionPointWise(cleanedQuestion);
    return [intro, questionBlock].filter(Boolean).join("\n\n") || fallback;
  }

  const combined = [cleanedReply, formatQuestionPointWise(cleanedQuestion)].filter(Boolean).join("\n\n").trim();
  return combined || fallback;
};

const toSingleLine = (value, fallback = "Not available") =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim() || fallback;

const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

const toBulletItems = (value, maxItems = 4) => {
  const normalized = String(value || "")
    .replace(/\r/g, "")
    .replace(/[â€¢â–ªâ—¦]/g, "\n")
    .trim();

  const parts = normalized
    .split(/\n+|(?<=[.!?])\s+/)
    .map((item) => item.replace(/^[-\d.)\s]+/, "").trim())
    .filter(Boolean);

  return [...new Set(parts)].slice(0, maxItems);
};

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

const SPECIALIST_SEARCH_HINTS = {
  Cardiologist: ["cardio", "heart"],
  Dentist: ["dent", "dental", "tooth", "teeth", "gum", "oral"],
  Dermatologist: ["derma", "skin"],
  Ophthalmologist: ["oph", "eye", "vision"],
  Orthopedic: ["ortho", "bone", "joint"],
  Gastroenterologist: ["gastro", "stomach", "digest", "abdomen"],
  Gynaecologist: ["gyn", "gyne", "women", "maternity", "obstetric"],
  "Psychiatrist / Counsellor": ["psych", "mental", "counsel", "behaviour", "behavior"],
  Paediatrician: ["pediatric", "paediatric", "children", "child", "kids"],
  Neurologist: ["neuro", "brain", "nerve"],
  Pulmonologist: ["pulmo", "lung", "chest"],
  "General Physician": ["clinic", "hospital", "doctor", "physician", "general", "multispeciality", "multispecialty"],
};

const SPECIALIST_NAME_ALIASES = {
  "general physician": "General Physician",
  "general doctor": "General Physician",
  physician: "General Physician",
  "family doctor": "General Physician",
  "internal medicine": "General Physician",
  "multispeciality hospital": "General Physician",
  "multispecialty hospital": "General Physician",
  dentist: "Dentist",
  dental: "Dentist",
  cardiologist: "Cardiologist",
  dermatologist: "Dermatologist",
  ophthalmologist: "Ophthalmologist",
  eye: "Ophthalmologist",
  orthopedic: "Orthopedic",
  orthopaedic: "Orthopedic",
  gastroenterologist: "Gastroenterologist",
  gastro: "Gastroenterologist",
  gynaecologist: "Gynaecologist",
  gynecologist: "Gynaecologist",
  psychiatrist: "Psychiatrist / Counsellor",
  counsellor: "Psychiatrist / Counsellor",
  counselor: "Psychiatrist / Counsellor",
  paediatrician: "Paediatrician",
  pediatrician: "Paediatrician",
  neurologist: "Neurologist",
  pulmonologist: "Pulmonologist",
};

const SPECIALIST_EXCLUSION_HINTS = {
  "General Physician": ["dent", "dental", "tooth", "teeth", "gum", "oral"],
  Cardiologist: ["dent", "dental", "tooth", "teeth", "gum", "oral"],
  Dermatologist: ["dent", "dental", "tooth", "teeth", "gum", "oral"],
  Ophthalmologist: ["dent", "dental", "tooth", "teeth", "gum", "oral"],
  Orthopedic: ["dent", "dental", "tooth", "teeth", "gum", "oral"],
  Gastroenterologist: ["dent", "dental", "tooth", "teeth", "gum", "oral"],
  Gynaecologist: ["dent", "dental", "tooth", "teeth", "gum", "oral"],
  "Psychiatrist / Counsellor": ["dent", "dental", "tooth", "teeth", "gum", "oral"],
  Paediatrician: ["dent", "dental", "tooth", "teeth", "gum", "oral"],
  Neurologist: ["dent", "dental", "tooth", "teeth", "gum", "oral"],
  Pulmonologist: ["dent", "dental", "tooth", "teeth", "gum", "oral"],
};

const toRadians = (value) => (value * Math.PI) / 180;

const calculateDistanceKm = (lat1, lon1, lat2, lon2) => {
  const earthRadiusKm = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
};

const formatFacilityAddress = (tags = {}) => {
  const parts = [
    tags["addr:housenumber"],
    tags["addr:street"],
    tags["addr:suburb"],
    tags["addr:city"],
  ].filter(Boolean);

  return parts.join(", ") || tags.address || "Address not available";
};

const scoreFacilityForSpecialist = (place, specialist) => {
  const hints = SPECIALIST_SEARCH_HINTS[specialist] || [];
  const searchable = `${place.name} ${place.type} ${place.speciality}`.toLowerCase();
  const exclusionHints = SPECIALIST_EXCLUSION_HINTS[specialist] || [];

  if (exclusionHints.some((hint) => searchable.includes(hint))) {
    return -999;
  }

  const hintScore = hints.reduce((sum, hint) => sum + (searchable.includes(hint) ? 3 : 0), 0);
  const amenityScore = place.type === "hospital" ? 2 : place.type === "clinic" ? 1.5 : 1;
  return hintScore + amenityScore - place.distanceKm * 0.15;
};

const fetchNearbyMedicalPlaces = async ({ latitude, longitude, specialist }) => {
  const query = `
    [out:json][timeout:20];
    (
      node(around:6000,${latitude},${longitude})[amenity=hospital];
      node(around:6000,${latitude},${longitude})[amenity=clinic];
      node(around:6000,${latitude},${longitude})[amenity=doctors];
      way(around:6000,${latitude},${longitude})[amenity=hospital];
      way(around:6000,${latitude},${longitude})[amenity=clinic];
      way(around:6000,${latitude},${longitude})[amenity=doctors];
      relation(around:6000,${latitude},${longitude})[amenity=hospital];
      relation(around:6000,${latitude},${longitude})[amenity=clinic];
      relation(around:6000,${latitude},${longitude})[amenity=doctors];
    );
    out center tags;
  `;

  let payload = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(`${endpoint}?data=${encodeURIComponent(query)}`);
      if (!response.ok) continue;
      payload = await response.json();
      if (payload?.elements?.length) break;
    } catch {
      continue;
    }
  }

  const elements = payload?.elements || [];
  const mappedPlaces = elements
    .map((element) => {
      const elementLat = element.lat ?? element.center?.lat;
      const elementLon = element.lon ?? element.center?.lon;
      const tags = element.tags || {};
      if (!elementLat || !elementLon) return null;

      const distanceKm = calculateDistanceKm(latitude, longitude, elementLat, elementLon);
      const name = tags.name || tags.operator || `${tags.amenity || "Medical"} facility`;
      const phone = tags.phone || tags["contact:phone"] || tags["contact:mobile"] || tags.mobile || "";
      return {
        id: `${element.type}-${element.id}`,
        name,
        address: formatFacilityAddress(tags),
        type: tags.amenity || tags.healthcare || "medical",
        speciality: tags.healthcare?.toLowerCase?.() || tags.health_speciality || tags.speciality || "",
        latitude: elementLat,
        longitude: elementLon,
        distanceKm,
        phone,
      };
    })
    .filter(Boolean)
    .filter((place, index, array) => array.findIndex((item) => item.name === place.name) === index);

  const relevantPlaces = mappedPlaces.filter((place) => scoreFacilityForSpecialist(place, specialist) > -900);
  const places = (relevantPlaces.length ? relevantPlaces : mappedPlaces)
    .sort((a, b) => {
      const scoreDiff = scoreFacilityForSpecialist(b, specialist) - scoreFacilityForSpecialist(a, specialist);
      if (Math.abs(scoreDiff) > 0.5) return scoreDiff;
      return a.distanceKm - b.distanceKm;
    })
    .slice(0, 3)
    .map((place) => ({
      ...place,
      distanceText: `${place.distanceKm.toFixed(1)} km`,
      mapsUrl: buildGoogleMapsSearchUrl(place.name, place.latitude, place.longitude),
    }));

  return places;
};

function App() {
  const [language, setLanguage] = useState("english");
  const [guestSessionId, setGuestSessionId] = useState(() => {
    try {
      const existing = sessionStorage.getItem("mg_guest_session_id");
      if (existing) return existing;
      const nextId = createGuestSessionId();
      sessionStorage.setItem("mg_guest_session_id", nextId);
      return nextId;
    } catch {
      return createGuestSessionId();
    }
  });
  const aiAbortControllerRef = useRef(null);
  const voiceSessionActiveRef = useRef(false);
  const voiceManualStopRef = useRef(false);
  const voiceSilenceTimerRef = useRef(null);
  const voiceTranscriptRef = useRef("");

  // â”€â”€ Auth state â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const [currentUser, setCurrentUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem("mg_user") || "null"); } catch { return null; }
  });
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState("login"); // "login" | "signup"
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");

  // Show auth modal on first visit if not logged in
  useEffect(() => {
    const dismissed = localStorage.getItem("mg_auth_dismissed");
    if (!currentUser && !dismissed) {
      setShowAuthModal(true);
    }
  }, [currentUser]);

  // â”€â”€ Guide / onboarding state â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const [showGuide, setShowGuide] = useState(false);
  const [guideStep, setGuideStep] = useState(0);
  const [agenticInput, setAgenticInput] = useState("");
  const [multiAgentLoading, setMultiAgentLoading] = useState(false);
  const [multiAgentTimeline, setMultiAgentTimeline] = useState([]);
  const [multiAgentReport, setMultiAgentReport] = useState(null);
  const [attachedReportFile, setAttachedReportFile] = useState(null);
  const [investigationMode, setInvestigationMode] = useState(false);
  const [investigationComplaint, setInvestigationComplaint] = useState("");
  const [investigationIntro, setInvestigationIntro] = useState(""); // eslint-disable-line no-unused-vars
  const [investigationQuestion, setInvestigationQuestion] = useState("");
  const [investigationQA, setInvestigationQA] = useState([]);
  const [consultationMessages, setConsultationMessages] = useState([]);
  const [mapDrawer, setMapDrawer] = useState({ open: false, title: "", url: "", places: [] });
  const [voiceMode, setVoiceMode] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState("");
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [summaryCopied, setSummaryCopied] = useState(false);
  const [consultationTimer, setConsultationTimer] = useState(0);
  const recognitionRef = useRef(null);
  const threadRef = useRef(null);

  const scrollToBottom = useCallback(() => {
    const chatContainer = threadRef.current;
    if (chatContainer) {
      chatContainer.scrollTop = chatContainer.scrollHeight;
    }
  }, []);

  const clearVoiceSilenceTimer = useCallback(() => {
    if (voiceSilenceTimerRef.current) {
      window.clearTimeout(voiceSilenceTimerRef.current);
      voiceSilenceTimerRef.current = null;
    }
  }, []);

  const scheduleVoiceSilenceStop = useCallback(() => {
    clearVoiceSilenceTimer();
    voiceSilenceTimerRef.current = window.setTimeout(() => {
      voiceSessionActiveRef.current = false;
      voiceManualStopRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore recognition stop error
        }
      }
      setIsListening(false);
      if (voiceTranscriptRef.current.trim()) {
        setVoiceStatus("Voice captured. You can edit the text before sending.");
      }
    }, 3000);
  }, [clearVoiceSilenceTimer]);

  // â”€â”€ Translations â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const t = T[language] || T.english;
  const guideT = T.english;

  const MULTI_AGENT_ORDER = useMemo(() => [
    { key: "orchestrator", label: t.orchestratorAgent },
    { key: "symptom", label: t.symptomAgent },
    { key: "medicine", label: t.medicineAgent },
    { key: "location", label: t.locationAgent },
    { key: "report", label: t.reportAgent },
  ], [t]);

  const GUIDE_STEPS = useMemo(() => [
    {
      emoji: "CARE",
      color: "#4F46E5",
      bg: "#ede9fe",
      title: guideT.guideFlowTitle1,
      subtitle: guideT.guideFlowSubtitle1,
      desc: guideT.guideFlowDesc1,
    },
    {
      emoji: "CHECK",
      color: "#0ea5e9",
      bg: "#e0f2fe",
      title: guideT.guideFlowTitle2,
      subtitle: guideT.guideFlowSubtitle2,
      desc: guideT.guideFlowDesc2,
    },
    {
      emoji: "MAP",
      color: "#10b981",
      bg: "#d1fae5",
      title: guideT.guideFlowTitle3,
      subtitle: guideT.guideFlowSubtitle3,
      desc: guideT.guideFlowDesc3,
    },
    {
      emoji: "DONE",
      color: "#f59e0b",
      bg: "#fef3c7",
      title: guideT.guideFlowTitle4,
      subtitle: guideT.guideFlowSubtitle4,
      desc: guideT.guideFlowDesc4,
    },
  ], [guideT]);

  const closeGuide = () => setShowGuide(false);
  const guideNext = () => {
    if (guideStep < GUIDE_STEPS.length - 1) setGuideStep((s) => s + 1);
    else closeGuide();
  };
  const guidePrev = () => setGuideStep((s) => Math.max(0, s - 1));
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [featureHistory, setFeatureHistory] = useState([]);
  const [consultationHistory, setConsultationHistory] = useState([]);
  const userHistoryScope = useMemo(() => {
    const rawScope = currentUser?.id || currentUser?.email || currentUser?.name || guestSessionId;
    return String(rawScope).trim().toLowerCase();
  }, [currentUser, guestSessionId]);
  const featureHistoryKey = useMemo(() => `mg_feature_history_${userHistoryScope}`, [userHistoryScope]);
  const consultationHistoryKey = useMemo(() => `mg_consultation_history_${userHistoryScope}`, [userHistoryScope]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(featureHistoryKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setFeatureHistory(Array.isArray(parsed) ? parsed : []);
    } catch {
      setFeatureHistory([]);
    }
  }, [featureHistoryKey]);

  useEffect(() => {
    localStorage.setItem(featureHistoryKey, JSON.stringify(featureHistory.slice(0, 100)));
  }, [featureHistory, featureHistoryKey]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(consultationHistoryKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setConsultationHistory(Array.isArray(parsed) ? parsed : []);
    } catch {
      setConsultationHistory([]);
    }
  }, [consultationHistoryKey]);

  useEffect(() => {
    localStorage.setItem(consultationHistoryKey, JSON.stringify(consultationHistory.slice(0, 30)));
  }, [consultationHistory, consultationHistoryKey]);

  const addFeatureHistory = useCallback((feature, title, detail) => {
    setFeatureHistory((prev) => [
      {
        id: Date.now() + Math.random(),
        feature,
        title,
        detail,
        time: new Date().toLocaleString(),
      },
      ...prev,
    ].slice(0, 100));
  }, []);

  const addConsultationHistory = useCallback((entry) => {
    setConsultationHistory((prev) => [
      {
        id: Date.now() + Math.random(),
        time: new Date().toLocaleString(),
        ...entry,
      },
      ...prev,
    ].slice(0, 30));
  }, []);

  const patientHistoryContext = useMemo(() => {
    if (!consultationHistory.length) {
      return "No previous consultation history is available for this patient.";
    }

    return consultationHistory
      .slice(0, 5)
      .map((entry, index) => [
        `Previous consultation ${index + 1}:`,
        `- Time: ${entry.time || "Unknown"}`,
        `- Complaint: ${entry.complaint || "Not available"}`,
        `- Summary: ${entry.summary || "Not available"}`,
        `- Severity: ${entry.seriousness || "Not available"}`,
        `- Medicine advice: ${entry.medicine || "Not available"}`,
      ].join("\n"))
      .join("\n\n");
  }, [consultationHistory]);

  const languageInstruction = useMemo(() => {
    switch (language) {
      case "hindi":
        return "Respond in very simple Hindi with easy words.";
      case "telugu":
        return "Respond in very simple Telugu with easy words.";
      default:
        return "Respond in very simple English with easy words.";
    }
  }, [language]);

  const isHistoryAdviceRequest = useCallback((text = "") => {
    const normalized = String(text || "").toLowerCase();
    return /history|previous|past|earlier|based on my health history/.test(normalized)
      && /measure|measures|precaution|precautions|improve|improvement|suggest|advice|recommend|care|prevention|prevent/.test(normalized);
  }, []);

  const isReportGenerationRequest = useCallback((text = "") => {
    const normalized = String(text || "").toLowerCase();
    return /\bgenerate report\b|\bcreate report\b|\bfinal report\b|\bmake report\b|\breport now\b|\bend consultation\b|\bsummarize now\b|\bsummary report\b/.test(normalized);
  }, []);

  const isSajiSuggestionRequest = useCallback((text = "") => {
    const normalized = String(text || "").toLowerCase();
    if (!/\bsaji\b/.test(normalized)) return false;
    return /suggest|advice|recommend|what should i do|what to do|next steps|precaution|care plan/.test(normalized);
  }, []);

  const pickVarietyFollowupQuestion = useCallback((qaList = []) => {
    const askedText = qaList.map((item) => String(item?.question || "").toLowerCase()).join(" ");
    const nextQuestion = INVESTIGATION_QUESTION_BANK.find((question) => {
      const stem = question.toLowerCase().split(/[,.?]/)[0].trim();
      return stem && !askedText.includes(stem);
    });
    return nextQuestion || "Please share one more important detail: symptom timing, severity, current medicines, chronic illnesses, and any allergy.";
  }, []);

  // â”€â”€ Auth handlers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const saveAuth = (user, token, isNew = false) => {
    setCurrentUser(user);
    localStorage.setItem("mg_user", JSON.stringify(user));
    localStorage.setItem("mg_token", token);
    setShowAuthModal(false);
    setAuthError("");
    setAuthName(""); setAuthEmail(""); setAuthPassword("");
    // Show guide automatically for brand-new signups
    if (isNew) {
      setLanguage("english");
      setGuideStep(0);
      setShowGuide(true);
    }
  };

  const handleSignup = async () => {
    if (!authName.trim() || !authEmail.trim() || !authPassword.trim()) {
      setAuthError("All fields are required."); return;
    }
    setAuthLoading(true); setAuthError("");
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: authName, email: authEmail, password: authPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error === "email_exists" ? t.authEmailExists : (data.error || t.authError));
      } else {
        saveAuth(data.user, data.token, true); // true = new user â†’ show guide
      }
    } catch { setAuthError("Cannot reach server. Please try again."); }
    finally { setAuthLoading(false); }
  };

  const handleLogin = async () => {
    if (!authEmail.trim() || !authPassword.trim()) {
      setAuthError("Email and password are required."); return;
    }
    setAuthLoading(true); setAuthError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: authEmail, password: authPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error === "invalid_credentials" ? t.authError : (data.error || t.authError));
      } else {
        saveAuth(data.user, data.token);
      }
    } catch { setAuthError("Cannot reach server. Please try again."); }
    finally { setAuthLoading(false); }
  };

  const handleLogout = () => {
    if (aiAbortControllerRef.current) {
      aiAbortControllerRef.current.abort();
      aiAbortControllerRef.current = null;
    }
    clearVoiceSilenceTimer();
    setCurrentUser(null);
    localStorage.removeItem("mg_user"); localStorage.removeItem("mg_token");
    localStorage.removeItem("mg_auth_dismissed");
  };

  const requireAuth = useCallback(() => {
    if (currentUser) return true;
    setAuthMode("login");
    setShowAuthModal(true);
    return false;
  }, [currentUser]);

  // â”€â”€ Activity logger (metadata only â€” no raw medical text) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const logActivity = useCallback(async (feature) => {
    try {
      await fetch("/api/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: currentUser?.id || "guest", feature, language }),
      });
    } catch { /* non-critical â€” ignore */ }
  }, [currentUser, language]);

  const getCurrentPosition = useCallback(() =>
    new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error(t.locationUnavailable));
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (position) => resolve(position),
        (error) => {
          if (error.code === error.PERMISSION_DENIED) {
            reject(new Error(t.locationPermissionDenied));
            return;
          }

          reject(new Error(t.locationFetchFailed));
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 0,
        }
      );
    }),
  [t]);

  const openMapsWindow = useCallback((url) => {
    const popup = window.open(url, "_blank", "noopener,noreferrer");
    popup?.focus?.();
  }, []);

  const speakText = useCallback((text) => {
    if (!voiceMode || !text || !window.speechSynthesis) return;

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.98;
    utterance.pitch = 1;
    utterance.lang = language === "hindi" ? "hi-IN" : language === "telugu" ? "te-IN" : "en-US";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }, [voiceMode, language]);

  const toUserErrorMessage = (message) => {
    const text = String(message || "");

    if (text.includes("AI service is currently unreachable from this network")) {
      return "Our AI health service is not reachable right now. Please connect to office or VPN network and try again.";
    }
    if (text.includes("ENOTFOUND") || text.includes("Failed to connect to Bob API")) {
      return "Unable to connect to the health AI service right now. Please try again after connecting to the required network.";
    }
    if (text.includes("401") || text.includes("403")) {
      return "Service authentication failed. Please contact the support team.";
    }

    return text || "Something went wrong. Please try again.";
  };

  const callAI = useCallback(async ({ textPrompt, imageBase64 = null, mediaType = null, pdfBase64 = null }) => {
    const userContent = [];

    if (textPrompt) {
      userContent.push({ type: "text", text: textPrompt });
    }
    if (imageBase64 && mediaType) {
      userContent.push({
        type: "image_url",
        image_url: {
          url: `data:${mediaType};base64,${imageBase64}`,
        },
      });
    }
    if (pdfBase64) {
      userContent.push({
        type: "text",
        text: `PDF data (base64 excerpt): ${pdfBase64.slice(0, 12000)}`,
      });
    }

    const controller = new AbortController();
    aiAbortControllerRef.current = controller;

    let response;
    try {
      response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        signal: controller.signal,
        body: JSON.stringify({
          systemPrompt: SYSTEM_PROMPT,
          languageInstruction,
          userContent:
            userContent.length === 1 && userContent[0].type === "text"
              ? userContent[0].text
              : userContent,
        }),
      });
    } catch (error) {
      if (error?.name === "AbortError") {
        throw new Error("Request stopped by user.");
      }
      throw new Error("Cannot reach backend server. Please make sure backend is running on port 5000.");
    } finally {
      if (aiAbortControllerRef.current === controller) {
        aiAbortControllerRef.current = null;
      }
    }

    if (!response.ok) {
      const errorPayload = await response.json().catch(() => ({}));
      throw new Error(errorPayload.error || `API Error: ${response.status}`);
    }

    const data = await response.json();
    const output = data?.text || "";
    if (!output) {
      throw new Error("No response text received from AI.");
    }

    return output;
  }, [languageInstruction]);

  const fileToBase64 = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        resolve(result.split(",")[1] || "");
      };
      reader.onerror = () => reject(new Error("Failed to read file."));
      reader.readAsDataURL(file);
    });

  const buildAttachmentPayload = useCallback(async () => {
    if (!attachedReportFile) return null;

    if (attachedReportFile.type === "application/pdf") {
      const base64 = await fileToBase64(attachedReportFile);
      return {
        pdfBase64: base64,
        note: `Attached report file: ${attachedReportFile.name} (PDF).`,
      };
    }

    if (attachedReportFile.type.startsWith("image/")) {
      const base64 = await fileToBase64(attachedReportFile);
      return {
        imageBase64: base64,
        mediaType: attachedReportFile.type,
        note: `Attached report image: ${attachedReportFile.name}.`,
      };
    }

    throw new Error("Please attach a PDF or image report file.");
  }, [attachedReportFile]);

  const buildInvestigationTranscript = useCallback((complaint, qaList) => {
    const lines = [
      `Initial complaint: ${complaint}`,
      "Investigation answers:",
      ...qaList.map((item, index) => `Q${index + 1}: ${item.question}\nA${index + 1}: ${item.answer}`),
    ];
    return lines.join("\n");
  }, []);

  const assessConsultationTurn = useCallback(async ({ complaint, latestInput, qaList, attachmentNote, minReached = false, maxReached = false, reportRequested = false, chatSuggestionRequested = false }) => {
    const historyText = qaList.length
      ? qaList.map((item, index) => `Q${index + 1}: ${item.question}\nA${index + 1}: ${item.answer}`).join("\n")
      : "No answers yet.";
    const directHistoryAdvice = isHistoryAdviceRequest(latestInput || complaint) && consultationHistory.length > 0;

    const response = await callAI({
      textPrompt:
        `You are a compassionate doctor talking to a patient. Think dynamically from complaint and answers. ` +
        `Ask one clear follow-up at a time when needed. ` +
        `Doctor reply must be warm, crystal clear, and short. ` +
        `Do not repeat the follow-up question inside Doctor reply. ` +
        `Follow-up question must contain only the question content, written in point-wise bullets using one bullet per missing detail. ` +
        `Keep follow-up questions varied. Cover duration/progression, severity/red-flags, medical history, medicines tried, allergies, and age/risk factors across turns. ` +
        `If the patient asks for guidance based on previous health history and enough history is available, answer directly with practical advice and do not ask more follow-up questions. ` +
        `If user asks for suggestions with keyword 'saji', provide suggestions in chat and do not finalize report in this step. ` +
        `If clear emergency red flags appear, do not ask more questions and switch to emergency response. ` +
        `If minimum answers are not reached (${minReached ? "YES" : "NO"}), Stage must be QUESTION unless emergency/direct-history advice applies. ` +
        `If report generation is not requested (${reportRequested ? "YES" : "NO"}), keep response conversational and avoid finalizing the report. ` +
        `If chat suggestion mode is requested (${chatSuggestionRequested ? "YES" : "NO"}), provide practical suggestions in Doctor reply and keep Stage as QUESTION unless emergency/direct-history advice applies. ` +
        `Return exactly these headings:\nStage:\nDoctor reply:\nFollow-up question:\nNeed medicine review:\nNeed nearby care:\nOpen map now:\nReasoning:\n\n` +
        `Allowed Stage values: QUESTION, FINAL, EMERGENCY\n` +
        `If max questions reached (${maxReached || directHistoryAdvice ? "YES" : "NO"}), do not ask more questions.\n` +
        `Patient previous history:\n${patientHistoryContext}\n\n` +
        `User complaint: ${complaint}${attachmentNote ? `\n${attachmentNote}` : ""}\n` +
        `Latest user message: ${latestInput || complaint}\n` +
        `Conversation so far:\n${historyText}`,
    });

    const stage = toSingleLine(extractHeadingValue(response, "Stage", "QUESTION"), "QUESTION").toUpperCase();
    const needsMedicine = /yes|true|required|needed/i.test(extractHeadingValue(response, "Need medicine review", "No"));
    const needsNearby = /yes|true|required|needed/i.test(extractHeadingValue(response, "Need nearby care", "No"));
    const openMapNow = /yes|true|required|needed/i.test(extractHeadingValue(response, "Open map now", "No"));

    return {
      stage,
      reply: extractHeadingValue(response, "Doctor reply", t.patientWaitingCopy),
      question: extractHeadingValue(response, "Follow-up question"),
      needsMedicine,
      needsNearby,
      openMapNow,
      reasoning: extractHeadingValue(response, "Reasoning", ""),
    };
  }, [callAI, consultationHistory.length, isHistoryAdviceRequest, patientHistoryContext, t.patientWaitingCopy]);

  const seedTimeline = useCallback(() => (
    MULTI_AGENT_ORDER.map((agent) => ({
      ...agent,
      status: "pending",
      detail: t.agentPending,
    }))
  ), [MULTI_AGENT_ORDER, t.agentPending]);

  const updateTimelineItem = useCallback((key, patch) => {
    setMultiAgentTimeline((prev) => prev.map((item) => (
      item.key === key ? { ...item, ...patch } : item
    )));
  }, []);

  const downloadMultiAgentPdf = useCallback(() => {
    if (!multiAgentReport) return;

    const doc = new jsPDF();
    const marginLeft = 16;
    const maxWidth = 178;
    let y = 18;

    const addBlock = (title, content) => {
      if (y > 265) {
        doc.addPage();
        y = 18;
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text(title, marginLeft, y);
      y += 7;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      const lines = doc.splitTextToSize(String(content || "-"), maxWidth);
      doc.text(lines, marginLeft, y);
      y += lines.length * 5 + 5;
    };

    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text(t.agenticReportTitle, marginLeft, y);
    y += 10;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(new Date().toLocaleString(), marginLeft, y);
    y += 10;

    addBlock(t.reportSummaryTitle, multiAgentReport.summary);
    addBlock(t.reportSymptomsTitle, multiAgentReport.symptomMeaning);
    addBlock(t.reportPriorityTitle, multiAgentReport.seriousness);
    addBlock(t.reportMedicineTitle, multiAgentReport.medicine);
    addBlock(t.reportDoctorPlanTitle, multiAgentReport.doctorPlan);
    addBlock(t.reportNearestTitle, multiAgentReport.nearestRecommendation);
    addBlock(t.reportEmergencyTitle, multiAgentReport.emergency);
    addBlock(
      t.nearbyOptionsTitle,
      multiAgentReport.nearbyPlaces?.length
        ? multiAgentReport.nearbyPlaces.map((place) => `${place.name} â€¢ ${place.distanceText} â€¢ ${place.address}`).join("\n")
        : t.noNearbyPlaces
    );

    doc.save("mediguide-care-report.pdf");
  }, [multiAgentReport, t]);

  const runMultiAgentCarePlan = useCallback(async (overrideInput = null) => {
    if (!requireAuth()) return;

    const userInput = String(overrideInput ?? agenticInput).trim();
    if (!userInput) return;

    setMultiAgentLoading(true);

    try {
      const attachmentPayload = await buildAttachmentPayload();
      const attachmentNote = attachmentPayload?.note ? `\n${attachmentPayload.note}` : "";

      let complaint = investigationComplaint;
      let qaList = investigationQA;

      if (!investigationMode) {
        complaint = userInput;
        qaList = [];
        setConsultationMessages([{ role: "patient", text: complaint }]);
        setInvestigationMode(true);
        setInvestigationComplaint(complaint);
        setInvestigationQA([]);
      } else {
        qaList = [...investigationQA, { question: investigationQuestion, answer: userInput }];
        setConsultationMessages((prev) => [...prev, { role: "patient", text: userInput }]);
        setInvestigationQA(qaList);
      }

      const reportRequested = isReportGenerationRequest(userInput);
      const chatSuggestionRequested = isSajiSuggestionRequest(userInput);
      const minReached = qaList.length >= MIN_INVESTIGATION_ANSWERS;
      const maxReached = qaList.length >= MAX_INVESTIGATION_ANSWERS;

      const consultationTurn = await assessConsultationTurn({
        complaint,
        latestInput: userInput,
        qaList,
        attachmentNote,
        minReached,
        maxReached,
        reportRequested,
        chatSuggestionRequested,
      });

      const doctorMessage = buildDoctorTurnMessage({
        reply: consultationTurn.reply,
        question: consultationTurn.stage === "QUESTION" ? consultationTurn.question : "",
        fallback: t.defaultQuestionPrompt,
      });
      setConsultationMessages((prev) => [...prev, { role: "doctor", text: doctorMessage }]);
      setInvestigationIntro(toSingleLine(consultationTurn.reply, t.patientWaitingCopy));

      if (consultationTurn.stage === "QUESTION" && !maxReached) {
        const aiQuestion = toSingleLine(consultationTurn.question, "");
        const nextQuestion = aiQuestion || pickVarietyFollowupQuestion(qaList);
        setInvestigationQuestion(nextQuestion);
        setAgenticInput("");
        return;
      }

      if (!minReached && consultationTurn.stage !== "EMERGENCY") {
        const pendingCount = Math.max(0, MIN_INVESTIGATION_ANSWERS - qaList.length);
        const varietyQuestion = pickVarietyFollowupQuestion(qaList);
        const reminder = pendingCount > 0
          ? `I need ${pendingCount} more answer${pendingCount > 1 ? "s" : ""} before I generate your final report. ${varietyQuestion}`
          : varietyQuestion;
        setConsultationMessages((prev) => [...prev, { role: "doctor", text: reminder }]);
        setInvestigationQuestion(varietyQuestion);
        setAgenticInput("");
        return;
      }

      if (!reportRequested && consultationTurn.stage !== "EMERGENCY") {
        setInvestigationQuestion("When you are ready for the final report, type: generate report");
        setVoiceStatus("Suggestions shared in chat. Say 'generate report' when you want the final report.");
        setAgenticInput("");
        return;
      }

      const userRequest = qaList.length
        ? buildInvestigationTranscript(complaint, qaList)
        : `Initial complaint: ${complaint}`;

      setMultiAgentReport(null);
      setMultiAgentTimeline(seedTimeline());
      logActivity("doctor-conversation-care-plan");

      updateTimelineItem("orchestrator", { status: "working", detail: t.orchestratorThinking });
      await wait(300);
      const orchestratorText = await callAI({
        textPrompt:
          `You are a patient-care coordinator. Analyze the user's single health request and plan the care tasks. ` +
          `Use exactly these English headings, keep the content short, simple, and in the requested language: ` +
          `User summary:\nSymptoms found:\nAge found:\nMedicines found:\nMain intent:\nPlan:\n\n` +
          `Patient previous history:\n${patientHistoryContext}\n\n` +
          `User request: ${userRequest}${attachmentNote}`,
        ...(attachmentPayload || {}),
      });

      const userSummary = extractHeadingValue(orchestratorText, "User summary");
      const symptomsFound = extractHeadingValue(orchestratorText, "Symptoms found");
      const ageFound = extractHeadingValue(orchestratorText, "Age found");
      const medicinesFound = extractHeadingValue(orchestratorText, "Medicines found");
      const planFound = extractHeadingValue(orchestratorText, "Plan");
      updateTimelineItem("orchestrator", {
        status: "done",
        detail: toSingleLine(`${userSummary}. ${planFound}`),
      });

      updateTimelineItem("symptom", { status: "working", detail: t.symptomAgentWorking });
      await wait(300);
      const symptomText = await callAI({
        textPrompt:
          `You are a symptom review specialist. Study the user's symptoms only. ` +
          `Use exactly these English headings, keep the content short, simple, and in the requested language: ` +
          `Severity:\nPossible condition:\nRisk note:\nImmediate action:\nSpecialist:\nSOS needed:\n\n` +
          `User request: ${userRequest}`,
      });

      const severityValue = extractHeadingValue(symptomText, "Severity");
      const conditionValue = extractHeadingValue(symptomText, "Possible condition");
      const immediateActionValue = extractHeadingValue(symptomText, "Immediate action");
      const specialistValue = extractHeadingValue(symptomText, "Specialist", inferSpecialistFromSymptoms(userRequest));
      const sosNeededValue = extractHeadingValue(symptomText, "SOS needed", "No");
      updateTimelineItem("symptom", {
        status: "done",
        detail: toSingleLine(`${severityValue} risk â€¢ ${conditionValue}`),
      });

      let medicinesChecked = "";
      let safetyNote = "";
      let interactionWarning = "";
      let medicineAction = "";
      let medicineText = "Medicine review not required for this consultation.";

      if (consultationTurn.needsMedicine) {
        updateTimelineItem("medicine", { status: "working", detail: t.medicineAgentWorking });
        await wait(300);
        medicineText = await callAI({
          textPrompt:
            `You are a medicine safety reviewer. Review medicines, age, and conditions from the user's single request. ` +
            `If no medicine is mentioned, clearly say that. ` +
            `Use exactly these English headings, keep the content short, simple, and in the requested language: ` +
            `Medicines checked:\nSafety note:\nInteraction warning:\nAge suitability:\nAction:\n\n` +
            `User request: ${userRequest}\nExtracted age: ${ageFound}\nExtracted medicines: ${medicinesFound}`,
        });

        medicinesChecked = extractHeadingValue(medicineText, "Medicines checked");
        safetyNote = extractHeadingValue(medicineText, "Safety note");
        interactionWarning = extractHeadingValue(medicineText, "Interaction warning");
        medicineAction = extractHeadingValue(medicineText, "Action");
        updateTimelineItem("medicine", {
          status: "done",
          detail: toSingleLine(`${medicinesChecked} â€¢ ${safetyNote}`),
        });
      } else {
        updateTimelineItem("medicine", {
          status: "done",
          detail: t.medicineNotNeeded,
        });
      }

      const needsNearbyCare = consultationTurn.needsNearby || consultationTurn.stage === "EMERGENCY";
      const aiSpecialist = normalizeSpecialistName(toSingleLine(specialistValue, ""));
      const finalSpecialist = resolveSpecialistFromContext(
        aiSpecialist,
        userRequest,
        complaint,
        userSummary,
        symptomsFound,
        conditionValue,
        immediateActionValue,
        consultationTurn.reply,
        consultationTurn.reasoning
      );
      let locationSummary = t.locationNotNeeded;
      let mapsUrl = "";
      let embedUrl = "";
      let coordinates = "â€”";
      let nearbyPlaces = [];
      let nearestPlace = null;

      if (needsNearbyCare) {
        updateTimelineItem("location", { status: "working", detail: t.locationAgentWorking });
        await wait(300);
        mapsUrl = buildGoogleMapsSearchUrl(`${finalSpecialist} near me`);
        embedUrl = buildGoogleMapsEmbedUrl(`${finalSpecialist} near me`);

        try {
          const position = await getCurrentPosition();
          const { latitude, longitude } = position.coords;
          coordinates = `${latitude.toFixed(3)}, ${longitude.toFixed(3)}`;
          mapsUrl = buildGoogleMapsSearchUrl(finalSpecialist, latitude, longitude);
          embedUrl = buildGoogleMapsEmbedUrl(finalSpecialist, latitude, longitude);
          nearbyPlaces = await fetchNearbyMedicalPlaces({ latitude, longitude, specialist: finalSpecialist });
          nearestPlace = nearbyPlaces[0] || null;
          locationSummary = nearestPlace
            ? `${nearestPlace.name} â€¢ ${nearestPlace.distanceText}`
            : `${finalSpecialist} â€¢ ${coordinates}`;
        } catch (error) {
          locationSummary = `${finalSpecialist} â€¢ ${t.locationFallback}`;
        }

        updateTimelineItem("location", {
          status: "done",
          detail: toSingleLine(locationSummary),
        });
      } else {
        updateTimelineItem("location", {
          status: "done",
          detail: t.locationNotNeeded,
        });
      }

      updateTimelineItem("report", { status: "working", detail: t.reportAgentWorking });
      await wait(300);
      const reportText = await callAI({
        textPrompt:
          `You are the final report writer. Combine the care outputs into one final health summary. ` +
          `Avoid jargon. Use plain patient-friendly language. ` +
          `Use exactly these English headings, keep the content clear and in the requested language: ` +
          `Problem explanation:\nWhat your symptoms suggest:\nMedicine advice:\nHow serious this looks:\nWhat you should do now:\nNearest doctor recommendation:\nEmergency note:\n\n` +
          `User summary: ${userSummary}\nSymptoms: ${symptomsFound}\nSymptom review: ${symptomText}\nMedicine review: ${medicineText}\nNearest place: ${nearestPlace ? `${nearestPlace.name}, ${nearestPlace.distanceText}, ${nearestPlace.address}` : locationSummary}\nNearby places: ${nearbyPlaces.map((place) => `${place.name} (${place.distanceText})`).join("; ") || "None found"}${attachmentNote}`,
        ...(attachmentPayload || {}),
      });

      const summaryValue = extractHeadingValue(reportText, "Problem explanation");
      const symptomMeaningValue = extractHeadingValue(reportText, "What your symptoms suggest");
      const medicineValue = extractHeadingValue(reportText, "Medicine advice");
      const seriousnessValue = extractHeadingValue(reportText, "How serious this looks");
      const doctorPlanValue = extractHeadingValue(reportText, "What you should do now");
      const nearestRecommendationValue = extractHeadingValue(reportText, "Nearest doctor recommendation");
      const emergencyValue = extractHeadingValue(reportText, "Emergency note");
      updateTimelineItem("report", {
        status: "done",
        detail: toSingleLine(summaryValue),
      });

      const compiledReport = {
        summary: summaryValue,
        symptomMeaning: symptomMeaningValue,
        seriousness: `${seriousnessValue} ${immediateActionValue}`.trim(),
        medicine: `${medicineValue} ${interactionWarning} ${medicineAction}`.trim(),
        doctorPlan: `${doctorPlanValue}`.trim(),
        nearestRecommendation: `${nearestRecommendationValue}`.trim(),
        emergency: `${emergencyValue} ${sosNeededValue}`.trim(),
        locationSummary,
        mapsUrl,
        embedUrl,
        specialist: finalSpecialist,
        nearestPlace,
        nearbyPlaces,
        locationEnabled: needsNearbyCare,
      };

      addConsultationHistory({
        complaint,
        summary: summaryValue,
        seriousness: `${seriousnessValue} ${immediateActionValue}`.trim(),
        medicine: `${medicineValue} ${interactionWarning} ${medicineAction}`.trim(),
        specialist: finalSpecialist,
      });

      const emergencyDetected = consultationTurn.stage === "EMERGENCY" || /yes|true|emergency|urgent|immediate|serious|critical/i.test(
        `${sosNeededValue} ${seriousnessValue} ${emergencyValue}`
      );

      setMultiAgentReport(compiledReport);
      setReportModalOpen(true);
      if ((emergencyDetected && needsNearbyCare) || consultationTurn.openMapNow) {
        setMapDrawer({
          open: true,
          title: t.mapDrawerTitle,
          url: mapsUrl || buildGoogleMapsSearchUrl(`${finalSpecialist} near me`),
          places: nearbyPlaces.slice(0, 3),
        });
      }
      addFeatureHistory(
        "symptom",
        t.agenticTitle,
        `${finalSpecialist} â€¢ ${complaint.slice(0, 120)}`
      );

      setInvestigationMode(false);
      setInvestigationComplaint("");
      setInvestigationIntro("");
      setInvestigationQuestion("");
      setInvestigationQA([]);
      setAgenticInput("");
      setVoiceStatus(t.reportReadyStatus);

    } catch (error) {
      if (error.message === "Request stopped by user.") {
        setVoiceStatus("Conversation stopped.");
        setMultiAgentTimeline((prev) => prev.map((item) => (
          item.status === "working" ? { ...item, status: "pending", detail: "Stopped" } : item
        )));
        return;
      }
      const message = toUserErrorMessage(error.message);
      setMultiAgentTimeline((prev) => prev.map((item) => (
        item.status === "done" ? item : { ...item, status: "error", detail: message }
      )));
    } finally {
      setMultiAgentLoading(false);
    }
  }, [
    requireAuth,
    agenticInput,
    investigationMode,
    investigationComplaint,
    investigationQuestion,
    investigationQA,
    seedTimeline,
    logActivity,
    updateTimelineItem,
    t,
    callAI,
    buildAttachmentPayload,
    buildInvestigationTranscript,
    assessConsultationTurn,
    isReportGenerationRequest,
    isSajiSuggestionRequest,
    pickVarietyFollowupQuestion,
    getCurrentPosition,
    addFeatureHistory,
    addConsultationHistory,
    patientHistoryContext,
  ]);

  const stopVoiceCapture = useCallback(() => {
    voiceSessionActiveRef.current = false;
    voiceManualStopRef.current = true;
    clearVoiceSilenceTimer();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore recognition stop error
      }
    }
    setIsListening(false);
    if (voiceTranscriptRef.current.trim()) {
      setVoiceStatus("Voice captured. You can edit the text before sending.");
    }
  }, [clearVoiceSilenceTimer]);

  const stopConversation = useCallback(() => {
    stopVoiceCapture();
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    if (aiAbortControllerRef.current) {
      aiAbortControllerRef.current.abort();
      aiAbortControllerRef.current = null;
    }
    setMultiAgentLoading(false);
    setVoiceStatus("Conversation stopped.");
  }, [stopVoiceCapture]);

  const startVoiceCapture = useCallback(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceStatus(t.voiceNotSupported);
      return;
    }

    if (window.speechSynthesis?.speaking) {
      return;
    }

    if (!recognitionRef.current) {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognitionRef.current = recognition;
    }

    const recognition = recognitionRef.current;
    recognition.lang = language === "hindi" ? "hi-IN" : language === "telugu" ? "te-IN" : "en-US";
    voiceSessionActiveRef.current = true;
    voiceManualStopRef.current = false;
    voiceTranscriptRef.current = agenticInput ? `${String(agenticInput).trim()} ` : "";

    recognition.onresult = (event) => {
      let finalTranscript = voiceTranscriptRef.current;
      let interimTranscript = "";

      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcriptPart = result?.[0]?.transcript || "";
        if (result.isFinal) {
          finalTranscript = `${finalTranscript} ${transcriptPart}`.trim();
        } else {
          interimTranscript += ` ${transcriptPart}`;
        }
      }

      voiceTranscriptRef.current = finalTranscript.trim();
      const nextTranscript = `${finalTranscript} ${interimTranscript}`.replace(/\s+/g, " ").trim();
      setAgenticInput(nextTranscript);
      setVoiceStatus(t.voiceListening);
      scheduleVoiceSilenceStop();
    };

    recognition.onerror = () => {
      clearVoiceSilenceTimer();
      voiceSessionActiveRef.current = false;
      setIsListening(false);
      setVoiceStatus(t.voiceError);
    };

    recognition.onend = () => {
      const shouldRestart = voiceSessionActiveRef.current && !voiceManualStopRef.current;
      if (shouldRestart) {
        try {
          recognition.start();
          return;
        } catch {
          // ignore restart failure
        }
      }

      setIsListening(false);
      if (voiceTranscriptRef.current.trim() && !voiceManualStopRef.current) {
        setVoiceStatus("Voice captured. You can edit the text before sending.");
      }
    };

    try {
      scheduleVoiceSilenceStop();
      setVoiceStatus(t.voiceListening);
      setIsListening(true);
      recognition.start();
    } catch {
      clearVoiceSilenceTimer();
      voiceSessionActiveRef.current = false;
      setIsListening(false);
      setVoiceStatus(t.voiceError);
    }
  }, [agenticInput, clearVoiceSilenceTimer, language, scheduleVoiceSilenceStop, t]);

  useEffect(() => {
    const lastMessage = consultationMessages[consultationMessages.length - 1];
    if (lastMessage?.role === "doctor") {
      speakText(lastMessage.text);
    }
  }, [consultationMessages, speakText]);

  useEffect(() => {
    if (!voiceMode || !investigationMode || !investigationQuestion || multiAgentLoading || isListening) return;
    const timer = window.setTimeout(() => {
      startVoiceCapture();
    }, 700);

    return () => clearTimeout(timer);
  }, [voiceMode, investigationMode, investigationQuestion, multiAgentLoading, isListening, startVoiceCapture]);

  useEffect(() => () => {
    clearVoiceSilenceTimer();
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, [clearVoiceSilenceTimer]);

  // â”€â”€ Consultation timer â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  useEffect(() => {
    if (!investigationMode) { setConsultationTimer(0); return; }
    const id = window.setInterval(() => setConsultationTimer((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [investigationMode]);

  // â”€â”€ Auto-scroll chat thread â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  useEffect(() => {
    scrollToBottom();
  }, [consultationMessages, multiAgentLoading, scrollToBottom]);

  const formatTimer = (secs) => {
    const m = String(Math.floor(secs / 60)).padStart(2, "0");
    const s = String(secs % 60).padStart(2, "0");
    return `${m}:${s}`;
  };

  const getSeverityPercent = (text = "") => {
    const low = text.toLowerCase();
    if (/critical|severe|emergency|urgent/.test(low)) return 90;
    if (/moderate|medium/.test(low)) return 55;
    if (/mild|low|minor/.test(low)) return 25;
    return 45;
  };

  const getSeverityLabel = (text = "") => {
    const low = text.toLowerCase();
    if (/critical|severe|emergency|urgent/.test(low)) return "Severe";
    if (/moderate|medium/.test(low)) return "Moderate";
    if (/mild|low|minor/.test(low)) return "Mild";
    return "Moderate";
  };

  const resetConsultation = () => {
    setInvestigationMode(false);
    setInvestigationComplaint("");
    setInvestigationIntro("");
    setInvestigationQuestion("");
    setInvestigationQA([]);
    setConsultationMessages([]);
    setAgenticInput("");
    setVoiceStatus("");
    setConsultationTimer(0);
    setMultiAgentReport(null);
    setMultiAgentTimeline([]);
  };

  const timelineStatusMap = Object.fromEntries(multiAgentTimeline.map((item) => [item.key, item.status]));
  const orchestrationSteps = [
    { key: "orchestrator", label: t.stepIntake },
    { key: "symptom", label: t.stepRisk },
    { key: "medicine", label: t.stepMedication },
    { key: "location", label: t.stepNearbyCare },
    { key: "report", label: t.stepReport },
  ].map((step) => ({
    ...step,
    status: timelineStatusMap[step.key] || "pending",
  }));

  const summaryBullets = toBulletItems(multiAgentReport?.summary, 4);
  const priorityBullets = toBulletItems(multiAgentReport?.seriousness, 3);
  const symptomBullets = toBulletItems(multiAgentReport?.symptomMeaning, 3);
  const medicineBullets = toBulletItems(multiAgentReport?.medicine, 3);
  const recommendationBullets = toBulletItems(`${multiAgentReport?.doctorPlan || ""} ${multiAgentReport?.nearestRecommendation || ""}`, 4);
  const emergencyBullets = toBulletItems(multiAgentReport?.emergency, 2);
  const visibleNearbyPlaces = multiAgentReport?.nearbyPlaces?.slice(0, 3) || [];
  const completedSteps = orchestrationSteps.filter((step) => step.status === "done").length; // eslint-disable-line no-unused-vars
  // investigationIntro rendered in right panel progress card

  const copySummary = async () => {
    if (!multiAgentReport) return;

    const text = [
      multiAgentReport.summary,
      multiAgentReport.seriousness,
      multiAgentReport.medicine,
      multiAgentReport.doctorPlan,
      multiAgentReport.nearestRecommendation,
      multiAgentReport.emergency,
    ].filter(Boolean).join("\n\n");

    try {
      await navigator.clipboard.writeText(text);
      setSummaryCopied(true);
      window.setTimeout(() => setSummaryCopied(false), 1600);
    } catch {
      setSummaryCopied(false);
    }
  };

  const openMapDrawer = (title, url, places = []) => {
    setMapDrawer({ open: true, title, url, places });
  };

  const closeMapDrawerPanel = () => {
    setMapDrawer({ open: false, title: "", url: "", places: [] });
  };

  const chatMessages = consultationMessages.length ? consultationMessages : [];
  const hasDraftInput = Boolean(agenticInput.trim());
  const composeButtonMode = multiAgentLoading
    ? "stop"
    : hasDraftInput
      ? "send"
      : isListening
        ? "stop-listening"
        : "voice";

  const handleComposeAction = () => {
    if (multiAgentLoading) {
      stopConversation();
      return;
    }

    if (hasDraftInput) {
      runMultiAgentCarePlan();
      return;
    }

    if (isListening) {
      stopVoiceCapture();
      return;
    }

    startVoiceCapture();
  };

  const composeButtonTitle = composeButtonMode === "stop"
    ? "Stop conversation"
    : composeButtonMode === "send"
      ? "Send message"
      : composeButtonMode === "stop-listening"
        ? "Stop listening"
        : "Start voice input";

  return (
    <div className="app-shell medudi-shell">
      <div className="app-bg" />
      <div className="medudi-app">
        <header className="medudi-nav">
          <div className="medudi-brand">
            <div className="brand-icon-mark"><Stethoscope size={18} /></div>
            <span className="brand-name">{t.brandName}</span>
            {/* <span className="medudi-brand-dot">â€¢</span>
            <span className="medudi-brand-sub">AI Multi-Doctor</span> */}
          </div>
          <nav className="medudi-nav-links">
            <button type="button" onClick={() => { setGuideStep(0); setShowGuide(true); }}>How It Works</button>
            {currentUser && <button type="button" onClick={() => setShowHistoryModal(true)}>History</button>}
          </nav>
          <div className="medudi-nav-user">
            {currentUser ? (
              <div className="user-pill">
                <div className="user-initial-avatar">{currentUser.name.trim().charAt(0).toUpperCase()}</div>
                <span className="user-pill-name">{currentUser.name}</span>
                <button className="user-logout-btn" type="button" onClick={handleLogout} title={t.logout}><LogOut size={13} /></button>
              </div>
            ) : (
              <>
                <button className="ghost-btn" type="button" onClick={() => { setAuthMode("login"); setShowAuthModal(true); }}>{t.login}</button>
                <button className="nav-signup-btn" type="button" onClick={() => { setAuthMode("signup"); setShowAuthModal(true); }}>{t.signup}</button>
              </>
            )}
          </div>
        </header>

        {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
        {/* TWO-PANEL WORKSPACE: Chat (left) | Health Summary (right) */}
        <div className="medudi-workspace">

          {/* LEFT: Chat Panel */}
          <div className="chat-panel">

            {(consultationMessages.length > 0 || multiAgentReport) && (
              <div style={{ padding: "12px 16px", borderBottom: "1px solid rgba(80, 120, 200, 0.3)" }}>
                <button type="button" className="new-consult-btn" onClick={resetConsultation}>
                  New Consultation
                </button>
              </div>
            )}

            {/* Doctor header */}
            <div className="chat-doc-head">
              <div className="chat-doc-info">
                <strong>AI Doctor</strong>
              </div>
            </div>

            {/* Thread */}
            <div className="chat-thread" ref={threadRef}>
              {!currentUser && (
                <div className="chat-guest-notice">{t.loginRequired}</div>
              )}
              {chatMessages.length === 0 && currentUser && (
                <div className="chat-empty-state">
                  <Activity size={36} />
                  <p>Tell me your symptoms and I'll help you understand what's going on.</p>
                </div>
              )}
              {chatMessages.map((msg, idx) => (
                <div key={`${msg.role}-${idx}`} className={`chat-msg-row ${msg.role}`}>
                  {msg.role === "doctor" && (
                    <div className="chat-bubble-wrap doctor">
                      <span className="chat-bubble-label">AI Doctor:</span>
                      <div className="chat-bubble doctor">{msg.text}</div>
                    </div>
                  )}
                  {msg.role === "patient" && (
                    <div className="chat-bubble-wrap patient">
                      <div className="chat-bubble patient">{msg.text}</div>
                    </div>
                  )}
                </div>
              ))}
              {multiAgentLoading && (
                <div className="chat-msg-row doctor">
                  <div className="chat-bubble-wrap doctor">
                    <span className="chat-bubble-label">AI Doctor:</span>
                    <div className="chat-bubble doctor speaking">
                      <div className="loader-spinner">
                        <div className="loader-dot" style={{ animationDelay: "0s" }} />
                        <div className="loader-dot" style={{ animationDelay: "0.2s" }} />
                        <div className="loader-dot" style={{ animationDelay: "0.4s" }} />
                      </div>
                      <span style={{ marginLeft: 8 }}>Working on it...</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Waveform row */}
            {isListening && <div className="chat-waveform-row">
              {[...Array(22)].map((_, i) => (
                <span key={i} className="cwb active" style={{ animationDelay: `${(i * 0.055).toFixed(2)}s` }} />
              ))}
            </div>}

            {/* Compose */}
            <div className="chat-compose">
              <div className="chat-compose-lang-select">
                <select value={language} onChange={(e) => setLanguage(e.target.value)} className="lang-select-dropdown">
                  <option value="english">English</option>
                  <option value="hindi">हिंदी</option>
                </select>
              </div>
              <span className="chat-compose-search-icon">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              </span>
              <textarea
                className="chat-compose-in"
                placeholder="Type your symptoms here..."
                value={agenticInput}
                onChange={(e) => setAgenticInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    runMultiAgentCarePlan();
                  }
                }}
                rows={1}
                disabled={multiAgentLoading}
              />
              <label htmlFor="chat-file-upload" className="chat-attach-btn" title={t.attachReportLabel}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
              </label>
              <input id="chat-file-upload" type="file" accept=".pdf,image/*" onChange={(e) => setAttachedReportFile(e.target.files?.[0] || null)} style={{ display: "none" }} />
              <button
                className={`chat-send-btn ${composeButtonMode}`.trim()}
                type="button"
                onClick={handleComposeAction}
                disabled={!currentUser}
                title={composeButtonTitle}
                aria-label={composeButtonTitle}
              >
                {composeButtonMode === "stop" ? <X size={20} /> : composeButtonMode === "send" ? <Send size={20} /> : composeButtonMode === "stop-listening" ? <MicOff size={20} /> : <Mic size={20} />}
              </button>
            </div>

            {voiceStatus && <div className="voice-status-text">{voiceStatus}</div>}

            {attachedReportFile && (
              <div className="chat-attached-pill">
                {attachedReportFile.name}
                <button type="button" onClick={() => setAttachedReportFile(null)}>&times;</button>
              </div>
            )}
          </div>

          {/* â”€â”€ RIGHT: Health Summary â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
          <div className="hs-panel">
            <h2 className="hs-title">Health Summary</h2>

            {!multiAgentReport ? (
              <div className="hs-empty">
                <div className="hs-agent-track">
                  {orchestrationSteps.map((step) => (
                    <div key={step.key} className={`hat-row ${step.status}`}>
                      <span className="hat-dot" />
                      <span className="hat-label">{step.label}</span>
                      {step.status === "working" && <span className="hat-spinner" />}
                      {step.status === "done" && <CheckCircle2 size={14} className="hat-check" />}
                    </div>
                  ))}
                </div>
                {!multiAgentLoading && (
                  <p className="hs-empty-hint">Start a consultation and your health summary will appear here in real time.</p>
                )}
              </div>
            ) : (
              <div className="hs-report">

                {/* Severity bar */}
                <div className="hs-severity">
                  <div className="hs-severity-labels">
                    <span>Severity</span>
                    <span className={`sev-badge sev-${getSeverityLabel(multiAgentReport.seriousness).toLowerCase()}`}>
                      {getSeverityLabel(multiAgentReport.seriousness)}
                    </span>
                  </div>
                  <div className="sev-track">
                    <div className="sev-fill" style={{ width: `${getSeverityPercent(multiAgentReport.seriousness)}%` }} />
                  </div>
                </div>

                {/* Diagnosis */}
                {summaryBullets.length > 0 && (
                  <div className="hs-section">
                    <h4 className="hs-sh"><Activity size={15} /> Diagnosis</h4>
                    {summaryBullets.map((item, i) => (
                      <div key={i} className="hs-item">
                        <span className="hsi-dot blue" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Medications */}
                {medicineBullets.length > 0 && (
                  <div className="hs-section">
                    <h4 className="hs-sh">Medications</h4>
                    {medicineBullets.map((item, i) => (
                      <div key={i} className="hs-item med-item">
                        <CheckCircle2 size={15} className="hsi-check" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Follow-up */}
                {recommendationBullets.length > 0 && (
                  <div className="hs-section">
                    <h4 className="hs-sh">Follow-Up Care</h4>
                    {recommendationBullets.map((item, i) => (
                      <div key={i} className="hs-item">
                        <CheckCircle2 size={15} className="hsi-check" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Nearby hospitals */}
                {multiAgentReport.locationEnabled && visibleNearbyPlaces.length > 0 && (
                  <div className="hs-section">
                    <h4 className="hs-sh"><MapPin size={15} /> Nearby Care</h4>
                    {visibleNearbyPlaces.map((place) => (
                      <div key={place.id} className="hs-hospital">
                        <div className="hs-hosp-map">
                          <iframe
                            title={place.name}
                            src={buildGoogleMapsEmbedUrl(place.name, place.latitude, place.longitude)}
                            loading="lazy"
                            referrerPolicy="no-referrer-when-downgrade"
                          />
                          <div className="hs-hosp-dist-badge">{place.distanceText}</div>
                        </div>
                        <div className="hs-hosp-info">
                          <strong>{place.name}</strong>
                          <small>{place.address}</small>
                          {place.phone ? (
                            <a href={`tel:${place.phone}`} className="hs-phone-link">
                              <Phone size={13} /> {place.phone}
                            </a>
                          ) : (
                            <span className="hs-phone-link muted">Call for appointment</span>
                          )}
                          <button className="hs-maps-open" type="button" onClick={() => openMapsWindow(place.mapsUrl)}>
                            Open in Maps →
                          </button>
                        </div>
                      </div>
                    ))}
                    {multiAgentReport.mapsUrl && (
                      <button className="hs-view-map-btn" type="button" onClick={() => openMapDrawer(t.mapDrawerTitle, multiAgentReport.mapsUrl, visibleNearbyPlaces)}>
                        <MapPin size={14} /> View full map
                      </button>
                    )}
                  </div>
                )}

                {/* Emergency */}
                {emergencyBullets.length > 0 && (
                  <div className="hs-section emergency-section">
                    <h4 className="hs-sh emergency-sh"><AlertTriangle size={15} /> Emergency Guidance</h4>
                    {emergencyBullets.map((item, i) => (
                      <div key={i} className="hs-item">
                        <span className="hsi-dot red" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Download */}
                <button className="hs-download-btn" type="button" onClick={downloadMultiAgentPdf}>
                  <Download size={17} /> Download Report
                </button>

                {/* Copy */}
                <button className="hs-copy-btn" type="button" onClick={copySummary}>
                  {summaryCopied ? "Copied!" : "Copy Summary"}
                </button>
              </div>
            )}
          </div>

        </div>{/* end medudi-workspace */}

        {mapDrawer.open && (
          <div className="map-drawer-overlay" onClick={(e) => { if (e.target.className === "map-drawer-overlay") closeMapDrawerPanel(); }}>
            <div className="map-drawer card-surface">
              <div className="map-drawer-head">
                <div>
                  <h3>{mapDrawer.title}</h3>
                  <p>{t.mapDrawerSubtitle}</p>
                </div>
                <button className="auth-close" type="button" onClick={closeMapDrawerPanel}>
                  <X size={18} />
                </button>
              </div>

                <iframe
                  title="care-map-drawer"
                  className="map-drawer-frame"
                  src={searchUrlToEmbedUrl(mapDrawer.url)}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
          </div>
        )}

        {reportModalOpen && multiAgentReport && (
          <div className="report-modal-overlay" onClick={(e) => { if (e.target.className === "report-modal-overlay") setReportModalOpen(false); }}>
            <div className="report-modal card-surface">
              <div className="final-report-shell">
                <div className="final-report-head">
                  <h2>{t.finalReportTitle}</h2>
                  <button className="auth-close" type="button" onClick={() => setReportModalOpen(false)}>
                    <X size={18} />
                  </button>
                </div>

                <div className="report-block">
                  <h3>{t.reportSummaryTitle}</h3>
                  <ul>
                    {summaryBullets.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                  <div className="report-subblock">
                    <strong>{t.reportPriorityTitle}</strong>
                    <ul>
                      {priorityBullets.map((item) => <li key={item}>{item}</li>)}
                    </ul>
                  </div>
                </div>

                <div className="report-block">
                  <h3>{t.reportSymptomsTitle}</h3>
                  <ul>
                    {symptomBullets.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>

                <div className="report-block">
                  <h3>{t.recommendationsTitle}</h3>
                  <ol>
                    {recommendationBullets.map((item) => <li key={item}>{item}</li>)}
                  </ol>
                </div>

                <div className="report-block">
                  <h3>{t.reportMedicineTitle}</h3>
                  <ul>
                    {medicineBullets.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>

                <div className="report-block">
                  <h3>{t.nearbyOptionsTitle}</h3>
                  {!multiAgentReport.locationEnabled ? (
                    <p className="empty-copy">{t.locationNotNeeded}</p>
                  ) : (
                    <>
                      {multiAgentReport.nearestPlace && (
                        <div className="clinic-highlight-row">
                          <strong>{multiAgentReport.nearestPlace.name}</strong>
                          <span>{multiAgentReport.nearestPlace.distanceText}</span>
                        </div>
                      )}
                      {visibleNearbyPlaces.length ? (
                        <div className="nearby-clinic-list simple">
                          {visibleNearbyPlaces.map((place) => (
                            <div key={place.id} className="nearby-clinic-row">
                              <div>
                                <strong>{place.name}</strong>
                                <small>{place.address}</small>
                              </div>
                              <div className="nearby-clinic-actions">
                                <span>{place.distanceText}</span>
                                <button className="link-btn compact-link-btn" type="button" onClick={() => openMapsWindow(place.mapsUrl)}>{t.openInMapsCompact}</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="empty-copy">{t.noNearbyPlaces}</p>
                      )}
                      {!!multiAgentReport.mapsUrl && (
                        <button className="outline-btn" type="button" onClick={() => openMapDrawer(t.mapDrawerTitle, multiAgentReport.mapsUrl, visibleNearbyPlaces)}>
                          {t.showMap}
                        </button>
                      )}
                    </>
                  )}
                </div>

                <div className="report-block emergency-report-block">
                  <h3>{t.reportEmergencyTitle}</h3>
                  <ul>
                    {emergencyBullets.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              </div>

              <div className="report-modal-actions">
                <button className="primary-btn" type="button" onClick={downloadMultiAgentPdf}>{t.downloadAgenticPdf}</button>
                <button className="outline-btn" type="button" onClick={copySummary}>{summaryCopied ? t.summaryCopied : t.copySummary}</button>
              </div>
            </div>
          </div>
        )}

        {/* â”€â”€ App Guide Modal â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
        {showGuide && (() => {
          const step = GUIDE_STEPS[guideStep];
          const isLast = guideStep === GUIDE_STEPS.length - 1;
          const isFirst = guideStep === 0;
          return (
            <div className="guide-overlay" onClick={(e) => { if (e.target.className === "guide-overlay") closeGuide(); }}>
              <div className="guide-modal">
                <button className="guide-close" type="button" onClick={closeGuide}><X size={17} /></button>

                {/* Progress dots */}
                <div className="guide-dots">
                  {GUIDE_STEPS.map((_, i) => (
                    <button
                      key={i}
                      type="button"
                      className={i === guideStep ? "guide-dot active" : "guide-dot"}
                      onClick={() => setGuideStep(i)}
                      style={i === guideStep ? { background: step.color } : {}}
                    />
                  ))}
                </div>

                {/* Illustration */}
                <div className="guide-illustration" style={{ background: step.bg }}>
                  <span className="guide-emoji">{step.emoji}</span>
                  <div className="guide-step-badge" style={{ background: step.color }}>
                    {guideStep + 1} / {GUIDE_STEPS.length}
                  </div>
                </div>

                {/* Content */}
                <div className="guide-content">
                  <p className="guide-subtitle" style={{ color: step.color }}>{step.subtitle}</p>
                  <h2 className="guide-title">{step.title}</h2>
                  <p className="guide-desc">{step.desc}</p>
                </div>

                {/* Actions */}
                <div className="guide-actions">
                  {!isFirst && (
                    <button className="guide-back-btn" type="button" onClick={guidePrev}>
                      <ChevronLeft size={16} /> {guideT.guideBack}
                    </button>
                  )}
                  <div style={{ flex: 1 }} />
                  {!isLast ? (
                    <button
                      className="guide-next-btn"
                      type="button"
                      style={{ background: step.color }}
                      onClick={guideNext}
                    >
                      {guideT.guideNext} <ChevronRight size={16} />
                    </button>
                  ) : (
                    <button
                      className="guide-next-btn"
                      type="button"
                      style={{ background: step.color }}
                      onClick={closeGuide}
                    >
                      {guideT.guideGetStarted}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {showHistoryModal && (
          <div className="history-overlay" onClick={(e) => { if (e.target.className === "history-overlay") setShowHistoryModal(false); }}>
            <div className="history-modal card-surface">
              <div className="history-head">
                <h3>{t.historyTitle}</h3>
                <div className="history-head-actions">
                  {!!(featureHistory.length || consultationHistory.length) && (
                    <button className="link-btn" type="button" onClick={() => { setFeatureHistory([]); setConsultationHistory([]); }}>
                      {t.historyClear}
                    </button>
                  )}
                  <button className="auth-close" type="button" onClick={() => setShowHistoryModal(false)}>
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div className="history-body">
                {featureHistory.length === 0 ? (
                  <p className="empty-copy">{t.historyEmpty}</p>
                ) : (
                  featureHistory.map((entry) => (
                    <div key={entry.id} className="history-row">
                      <span className="history-chip">{entry.title}</span>
                      <p>{entry.detail}</p>
                      <small>{entry.time}</small>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* â”€â”€ Auth Modal â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
        {showAuthModal && (
          <div className="auth-overlay">
            <div className="auth-modal card-surface">
              <button className="auth-close" type="button" onClick={() => setShowAuthModal(false)}><X size={18} /></button>
              <div className="auth-header">
                <div className="auth-brand-lockup">
                  <div className="brand-icon-mark auth-brand-icon"><Stethoscope size={20} /></div>
                  <div className="auth-brand-text">
                    <span className="auth-brand-name">MediGuide AI</span>
                    <span className="auth-brand-tag">Smart health guidance</span>
                  </div>
                </div>
                <h2>{t.authWelcome}</h2>
                <p>{t.authWelcomeSub}</p>
              </div>
              <div className="auth-tabs">
                <button
                  type="button"
                  className={authMode === "login" ? "auth-tab active" : "auth-tab"}
                  onClick={() => { setAuthMode("login"); setAuthError(""); }}
                >{t.authLoginTab}</button>
                <button
                  type="button"
                  className={authMode === "signup" ? "auth-tab active" : "auth-tab"}
                  onClick={() => { setAuthMode("signup"); setAuthError(""); }}
                >{t.authSignupTab}</button>
              </div>

              <div className="auth-body">
                {authMode === "signup" && (
                  <div className="auth-field">
                    <label>{t.authName}</label>
                    <input
                      type="text"
                      placeholder={t.authNamePlaceholder}
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                      autoComplete="name"
                    />
                  </div>
                )}
                <div className="auth-field">
                  <label>{t.authEmail}</label>
                  <input
                    type="email"
                    placeholder={t.authEmailPlaceholder}
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    autoComplete="email"
                  />
                </div>
                <div className="auth-field">
                  <label>{t.authPassword}</label>
                  <input
                    type="password"
                    placeholder={t.authPasswordPlaceholder}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    autoComplete={authMode === "login" ? "current-password" : "new-password"}
                    onKeyDown={(e) => { if (e.key === "Enter") authMode === "login" ? handleLogin() : handleSignup(); }}
                  />
                </div>

                {authError && <p className="auth-error">{authError}</p>}

                <button
                  className="primary-btn auth-submit"
                  type="button"
                  onClick={authMode === "login" ? handleLogin : handleSignup}
                  disabled={authLoading}
                >
                  {authLoading
                    ? (authMode === "login" ? t.authLoggingIn : t.authSigningUp)
                    : (authMode === "login" ? t.authLoginBtn : t.authSignupBtn)}
                </button>

                <button
                  className="link-btn auth-switch"
                  type="button"
                  onClick={() => { setAuthMode(authMode === "login" ? "signup" : "login"); setAuthError(""); }}
                >
                  {authMode === "login" ? t.authSwitchToSignup : t.authSwitchToLogin}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

export default App;
