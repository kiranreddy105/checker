import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

const resources = {
  en: {
    translation: {
      brand: 'ScribeGuard AI',
      tagline: 'Write Original. Verify Confidently.',
      nav: {
        dashboard: 'Dashboard',
        checker: 'Plagiarism Checker',
        humanizer: 'AI Humanizer',
        assistant: 'Writing Assistant',
        documents: 'Document History',
        reports: 'Reports',
        settings: 'Settings',
        admin: 'Admin Panel',
        logout: 'Sign Out',
      },
      dashboard: {
        title: 'Academic Integrity Workspace',
        totalDocs: 'Documents Uploaded',
        wordsAnalyzed: 'Words Analyzed',
        totalChecks: 'Similarity Checks',
        avgSimilarity: 'Average Similarity',
        docsImproved: 'Documents Improved',
        remainingQuota: 'Monthly Quota Remaining',
      },
      checker: {
        title: 'Plagiarism & Similarity Analyzer',
        uploadHint: 'Drag & drop PDF, DOCX, or TXT (max 50MB)',
        runScan: 'Run Plagiarism Check',
        localNotice:
          'Demo / Local Overlap Mode: compares internal structure, repeated phrases, and your own private corpus. This is not an internet-wide scan.',
      },
      humanizer: {
        title: 'AI Text Humanizer & Clarity Refiner',
        subtitle:
          'Transform stiff, repetitive, or awkward phrasing into clear, natural prose while preserving your meaning and facts.',
      },
      assistant: {
        title: 'Writing Assistant, Editor & Citations',
        subtitle:
          'Compare original vs revised versions, evaluate 8 writing quality metrics, manage IEEE/APA citations, and export.',
      },
      documents: {
        title: 'My Documents',
      },
      reports: {
        title: 'Similarity & Writing Analysis History',
      },
      settings: {
        title: 'Account, Profile & Privacy Settings',
        language: 'Interface Language',
        save: 'Save Changes',
      },
    },
  },
  hi: {
    translation: {
      brand: 'ScribeGuard AI',
      tagline: 'मौलिक लिखें। आत्मविश्वास से सत्यापित करें।',
      nav: {
        dashboard: 'डैशबोर्ड',
        checker: 'साहित्यिक चोरी जांच',
        humanizer: 'AI ह्यूमनाइज़र',
        assistant: 'लेखन सहायक',
        documents: 'दस्तावेज़ इतिहास',
        reports: 'रिपोर्ट्स',
        settings: 'सेटिंग्स',
        admin: 'एडमिन पैनल',
        logout: 'लॉग आउट',
      },
      dashboard: {
        title: 'शैक्षणिक अखंडता कार्यक्षेत्र',
        totalDocs: 'अपलोड किए गए दस्तावेज़',
        wordsAnalyzed: 'विश्लेषित शब्द',
        totalChecks: 'समानता जांच',
        avgSimilarity: 'औसत समानता',
        docsImproved: 'सुधारे गए दस्तावेज़',
        remainingQuota: 'मासिक कोटा शेष',
      },
      checker: {
        title: 'साहित्यिक चोरी और समानता विश्लेषक',
        uploadHint: 'PDF, DOCX या TXT खींचें और छोड़ें (अधिकतम 50MB)',
        runScan: 'समानता विश्लेषण करें',
        localNotice:
          'स्थानीय / डेमो मोड: केवल आंतरिक पुनरावृत्ति और आपके निजी दस्तावेज़ों से तुलना करता है। यह इंटरनेट-व्यापी स्कैन नहीं है।',
      },
      humanizer: {
        title: 'AI पाठ ह्यूमनाइज़र और स्पष्टता शोधक',
        subtitle:
          'मूल अर्थ और तथ्यों को सुरक्षित रखते हुए कठिन या दोहराव वाले वाक्यों को स्वाभाविक और स्पष्ट बनाएं।',
      },
      assistant: {
        title: 'लेखन सहायक, संपादक और उद्धरण',
        subtitle:
          'मूल और संशोधित संस्करणों की तुलना करें, 8 लेखन गुणवत्ता मेट्रिक्स देखें, और IEEE/APA उद्धरण प्रबंधित करें।',
      },
      documents: {
        title: 'मेरे दस्तावेज़',
      },
      reports: {
        title: 'समानता और लेखन विश्लेषण इतिहास',
      },
      settings: {
        title: 'खाता, प्रोफ़ाइल और गोपनीयता सेटिंग्स',
        language: 'इंटरफ़ेस भाषा',
        save: 'परिवर्तन सहेजें',
      },
    },
  },
  te: {
    translation: {
      brand: 'ScribeGuard AI',
      tagline: 'మౌలికంగా రాయండి. నమ్మకంగా ధృవీకరించండి.',
      nav: {
        dashboard: 'డాష్‌బోర్డ్',
        checker: 'ప్లాజియరిజం చెకర్',
        humanizer: 'AI హ్యూమనైజర్',
        assistant: 'రైటింగ్ అసిస్టెంట్',
        documents: 'డాక్యుమెంట్ చరిత్ర',
        reports: 'నివేదికలు',
        settings: 'సెట్టింగ్స్',
        admin: 'అడ్మిన్ ప్యానెల్',
        logout: 'లాగ్ అవుట్',
      },
      dashboard: {
        title: 'అకడమిక్ సమగ్రత వర్క్‌స్పేస్',
        totalDocs: 'అప్‌లోడ్ చేసిన డాక్యుమెంట్లు',
        wordsAnalyzed: 'విశ్లేషించిన పదాలు',
        totalChecks: 'సారూప్యత తనిఖీలు',
        avgSimilarity: 'సగటు సారూప్యత',
        docsImproved: 'మెరుగుపరిచిన డాక్యుమెంట్లు',
        remainingQuota: 'మిగిలిన నెలవారీ కోటా',
      },
      checker: {
        title: 'ప్లాజియరిజం & సారూప్యత విశ్లేషకుడు',
        uploadHint: 'PDF, DOCX లేదా TXT ఫైల్‌ను డ్రాగ్ చేసి వదలండి (గరిష్టంగా 50MB)',
        runScan: 'సారూప్యతను విశ్లేషించండి',
        localNotice:
          'లోకల్ / డెమో మోడ్: అంతర్గత పునరావృతం మరియు మీ స్వంత ప్రైవేట్ డాక్యుమెంట్లతో మాత్రమే పోలుస్తుంది.',
      },
      humanizer: {
        title: 'AI టెక్స్ట్ హ్యూమనైజర్ & స్పష్టత మెరుగుదల',
        subtitle: 'అర్థం మరియు వాస్తవాలను మార్చకుండా సహజమైన మరియు స్పష్టమైన విద్యా రచనను రూపొందించండి.',
      },
      assistant: {
        title: 'రైటింగ్ అసిస్టెంట్, ఎడిటర్ & సైటేషన్స్',
        subtitle: 'అసలు మరియు సవరించిన వెర్షన్లను పోల్చండి, 8 నాణ్యత కొలమానాలను చూడండి మరియు ఎగుమతి చేయండి.',
      },
      documents: {
        title: 'నా డాక్యుమెంట్లు',
      },
      reports: {
        title: 'సారూప్యత & విశ్లేషణ చరిత్ర',
      },
      settings: {
        title: 'ఖాతా, ప్రొఫైల్ & గోప్యతా సెట్టింగ్స్',
        language: 'ఇంటర్‌ఫేస్ భాష',
        save: 'మార్పులను సేవ్ చేయండి',
      },
    },
  },
};

const savedLang = typeof window !== 'undefined' ? localStorage.getItem('sg_language') || 'en' : 'en';

i18n.use(initReactI18next).init({
  resources,
  lng: savedLang,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export default i18n;
