import { Language } from '../types';

export interface TranslationBundle {
  brandName: string;
  tagline: string;
  nav: {
    home: string;
    schemes: string;
    jobs: string;
    eligibility: string;
    community: string;
    notifications: string;
    dashboard: string;
    applications: string;
    admin: string;
    login: string;
    signup: string;
    aiAssistant: string;
  };
  hero: {
    heading: string;
    subtitle: string;
    searchPlaceholder: string;
    searchButton: string;
    exploreCta: string;
    eligibilityCta: string;
    assistantCta: string;
    trustNote: string;
  };
  sections: {
    quickAccess: string;
    quickAccessSub: string;
    latestOpportunities: string;
    closingSoon: string;
    recommendedSchemes: string;
    latestJobs: string;
    howItWorks: string;
    communityHeading: string;
    aiIntroHeading: string;
  };
  common: {
    viewDetails: string;
    applyNow: string;
    save: string;
    saved: string;
    officialPortal: string;
    demoNote: string;
    deadline: string;
    ongoing: string;
    compare: string;
  };
  chatbot: {
    title: string;
    subtitle: string;
    placeholder: string;
    clearChat: string;
    copy: string;
    copied: string;
    voiceLabel: string;
    thinking: string;
    retry: string;
    errorTitle: string;
    recommendedLabel: string;
    webCitationsLabel: string;
    officialSourceBadge: string;
    webSourceBadge: string;
    followUpLabel: string;
    voiceListening: string;
    voiceUnsupported: string;
    voiceError: string;
    privacyNotice: string;
    clearedMessage: string;
    suggestedQuestions: string[];
  };
}

export const TRANSLATIONS: Record<Language, TranslationBundle> = {
  en: {
    brandName: 'JanSathi AI',
    tagline: 'Every Opportunity. Every Citizen. One Platform.',
    nav: {
      home: 'Home',
      schemes: 'Find Schemes',
      jobs: 'Gov Jobs',
      eligibility: 'Eligibility',
      community: 'Community',
      notifications: 'Alerts',
      dashboard: 'Dashboard',
      applications: 'Applications',
      admin: 'Admin',
      login: 'Login',
      signup: 'Sign Up',
      aiAssistant: 'AI Assistant',
    },
    hero: {
      heading: "Don't Miss What the Government Has for You.",
      subtitle:
        'Discover government schemes, jobs, scholarships and benefits that match your eligibility – all in one place.',
      searchPlaceholder: 'Search schemes, jobs, scholarships (e.g. Ayushman, PM-KISAN, SSC)...',
      searchButton: 'Search',
      exploreCta: 'Explore Opportunities',
      eligibilityCta: 'Check My Eligibility',
      assistantCta: 'AI Assistant',
      trustNote: 'No Aadhaar or bank account details required to browse or check eligibility.',
    },
    sections: {
      quickAccess: 'Quick Access Categories',
      quickAccessSub: 'Browse Central and State public welfare programs, scholarships, and recruitment portals by sector.',
      latestOpportunities: 'Latest Opportunities',
      closingSoon: 'Opportunities Closing Soon',
      recommendedSchemes: 'Recommended Schemes',
      latestJobs: 'Latest Government Recruitment',
      howItWorks: 'How JanSathi AI Works',
      communityHeading: 'Community Awareness & Local Camps',
      aiIntroHeading: 'Meet JanSathi AI Assistant',
    },
    common: {
      viewDetails: 'View Details',
      applyNow: 'Apply Now',
      save: 'Save',
      saved: 'Saved',
      officialPortal: 'Official Portal',
      demoNote: 'Demonstration Summary',
      deadline: 'Deadline',
      ongoing: 'Ongoing / Rolling',
      compare: 'Compare',
    },
    chatbot: {
      title: 'JanSathi AI Assistant',
      subtitle: 'Ask about verified schemes, scholarships & employment services',
      placeholder: 'Ask a question (e.g., Scholarships for engineering students?)',
      clearChat: 'Clear',
      copy: 'Copy',
      copied: 'Copied',
      voiceLabel: 'Voice input',
      thinking: 'Checking verified opportunities with JanSathi AI...',
      retry: 'Retry',
      errorTitle: 'Assistant response unavailable',
      recommendedLabel: 'Verified Catalog Matches',
      webCitationsLabel: 'Live Web Citations',
      officialSourceBadge: 'Official .gov.in / .nic.in',
      webSourceBadge: 'Web Source',
      followUpLabel: 'Suggested follow-ups',
      voiceListening: 'Listening... speak your question',
      voiceUnsupported: 'Voice input is not supported in this browser. Please type your question below.',
      voiceError: 'Could not capture voice input. Check microphone permissions or type your question.',
      privacyNotice: 'Sensitive numbers/emails were masked automatically. Never share Aadhaar, PAN, or bank details.',
      clearedMessage:
        'Conversation cleared. Ask me anything about verified Indian government schemes, scholarships, financial inclusion, or official employment portals.',
      suggestedQuestions: [
        'Scholarships for engineering students?',
        'How does PMJDY zero-balance bank account work?',
        'How can I find jobs on NCS portal?',
        'Who is eligible for AICTE Pragati Scholarship?',
      ],
    },
  },
  hi: {
    brandName: 'जनसाथी AI',
    tagline: 'हर अवसर। हर नागरिक। एक मंच।',
    nav: {
      home: 'होम',
      schemes: 'योजनाएं खोजें',
      jobs: 'सरकारी नौकरियां',
      eligibility: 'पात्रता जांच',
      community: 'समुदाय',
      notifications: 'सूचनाएं',
      dashboard: 'डैशबोर्ड',
      applications: 'मेरे आवेदन',
      admin: 'प्रशासन',
      login: 'लॉगिन',
      signup: 'साइन अप',
      aiAssistant: 'AI सहायक',
    },
    hero: {
      heading: 'सरकार की आपके लिए योजनाओं को न चूकें।',
      subtitle:
        'अपनी पात्रता के अनुसार सरकारी योजनाएं, नौकरियां, छात्रवृत्ति और लाभ एक ही स्थान पर खोजें।',
      searchPlaceholder: 'योजनाएं, नौकरियां, छात्रवृत्ति खोजें (जैसे आयुष्मान, पीएम-किसान)...',
      searchButton: 'खोजें',
      exploreCta: 'अवसर देखें',
      eligibilityCta: 'पात्रता जांचें',
      assistantCta: 'AI सहायक',
      trustNote: 'योजनाएं देखने या पात्रता जांचने के लिए आधार या बैंक खाते की जानकारी आवश्यक नहीं है।',
    },
    sections: {
      quickAccess: 'प्रमुख श्रेणियां',
      quickAccessSub: 'केंद्र और राज्य की जनकल्याणकारी योजनाओं, छात्रवृत्ति और भर्ती पोर्टल को क्षेत्र के अनुसार देखें।',
      latestOpportunities: 'नवीनतम अवसर',
      closingSoon: 'शीघ्र बंद होने वाले अवसर',
      recommendedSchemes: 'अनुशंसित योजनाएं',
      latestJobs: 'नवीनतम सरकारी भर्तियां',
      howItWorks: 'जनसाथी AI कैसे काम करता है',
      communityHeading: 'सामुदायिक जागरूकता और स्थानीय शिविर',
      aiIntroHeading: 'जनसाथी AI सहायक से मिलें',
    },
    common: {
      viewDetails: 'विवरण देखें',
      applyNow: 'आवेदन करें',
      save: 'सहेजें',
      saved: 'सहेजा गया',
      officialPortal: 'आधिकारिक पोर्टल',
      demoNote: 'प्रदर्शन सारांश',
      deadline: 'अंतिम तिथि',
      ongoing: 'निरंतर खुली',
      compare: 'तुलना करें',
    },
    chatbot: {
      title: 'जनसाथी AI सहायक',
      subtitle: 'सत्यापित योजनाओं, छात्रवृत्ति और रोज़गार पोर्टल के बारे में पूछें',
      placeholder: 'अपना प्रश्न लिखें (जैसे इंजीनियरिंग छात्रवृत्ति के बारे में बताएं)',
      clearChat: 'साफ़ करें',
      copy: 'कॉपी करें',
      copied: 'कॉपी हुआ',
      voiceLabel: 'वॉयस इनपुट',
      thinking: 'जनसाथी AI सत्यापित अवसरों की जांच कर रहा है...',
      retry: 'पुनः प्रयास करें',
      errorTitle: 'सहायक उत्तर उपलब्ध नहीं है',
      recommendedLabel: 'सत्यापित कैटलॉग मिलान',
      webCitationsLabel: 'लाइव वेब संदर्भ',
      officialSourceBadge: 'आधिकारिक .gov.in / .nic.in',
      webSourceBadge: 'वेब स्रोत',
      followUpLabel: 'अगले संभावित प्रश्न',
      voiceListening: 'सुन रहा हूँ... अपना प्रश्न बोलें',
      voiceUnsupported: 'इस ब्राउज़र में वॉयस इनपुट उपलब्ध नहीं है। कृपया नीचे टाइप करें।',
      voiceError: 'वॉयस इनपुट प्राप्त नहीं हो सका। माइक्रोफ़ोन अनुमति जांचें या प्रश्न टाइप करें।',
      privacyNotice: 'संवेदनशील नंबर/ईमेल स्वतः छिपा दिए गए हैं। कृपया आधार, पैन या बैंक विवरण साझा न करें।',
      clearedMessage:
        'बातचीत साफ़ कर दी गई है। आप मुझसे सत्यापित सरकारी योजनाओं, छात्रवृत्ति, जन-धन खाते या राष्ट्रीय करियर सेवा पोर्टल के बारे में पूछ सकते हैं।',
      suggestedQuestions: [
        'इंजीनियरिंग छात्रों के लिए कौन सी छात्रवृत्ति है?',
        'PMJDY जन-धन खाता कैसे खुलवाएं?',
        'NCS पोर्टल से नौकरी कैसे खोजें?',
        'AICTE प्रगति छात्रवृत्ति की पात्रता क्या है?',
      ],
    },
  },
  kn: {
    brandName: 'ಜನಸಾಥಿ AI',
    tagline: 'ಪ್ರತಿ ಅವಕಾಶ. ಪ್ರತಿ ನಾಗರಿಕ. ಒಂದು ವೇದಿಕೆ.',
    nav: {
      home: 'ಮುಖಪುಟ',
      schemes: 'ಯೋಜನೆಗಳು',
      jobs: 'ಸರ್ಕಾರಿ ಉದ್ಯೋಗ',
      eligibility: 'ಅರ್ಹತೆ ಪರಿಶೀಲನೆ',
      community: 'ಸಮುದಾಯ',
      notifications: 'ಸೂಚನೆಗಳು',
      dashboard: 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್',
      applications: 'ನನ್ನ ಅರ್ಜಿಗಳು',
      admin: 'ನಿರ್ವಹಣೆ',
      login: 'ಲಾಗಿನ್',
      signup: 'ನೋಂದಣಿ',
      aiAssistant: 'AI ಸಹಾಯಕ',
    },
    hero: {
      heading: 'ಸರ್ಕಾರದ ಯೋಜನೆಗಳು ಮತ್ತು ಅವಕಾಶಗಳನ್ನು ಕಳೆದುಕೊಳ್ಳಬೇಡಿ.',
      subtitle:
        'ನಿಮ್ಮ ಅರ್ಹತೆಗೆ ತಕ್ಕ ಸರ್ಕಾರಿ ಯೋಜನೆಗಳು, ಉದ್ಯೋಗಗಳು, ವಿದ್ಯಾರ್ಥಿವೇತನ ಮತ್ತು ಸೌಲಭ್ಯಗಳನ್ನು ಒಂದೇ ಸ್ಥಳದಲ್ಲಿ ಹುಡುಕಿ.',
      searchPlaceholder: 'ಯೋಜನೆಗಳು, ಉದ್ಯೋಗಗಳು, ವಿದ್ಯಾರ್ಥಿವೇತನ ಹುಡುಕಿ (ಉದಾ. ಆಯುಷ್ಮಾನ್)...',
      searchButton: 'ಹುಡುಕಿ',
      exploreCta: 'ಅವಕಾಶಗಳನ್ನು ನೋಡಿ',
      eligibilityCta: 'ಅರ್ಹತೆ ಪರಿಶೀಲಿಸಿ',
      assistantCta: 'AI ಸಹಾಯಕ',
      trustNote: 'ಅರ್ಹತೆ ಪರಿಶೀಲಿಸಲು ಆಧಾರ್ ಅಥವಾ ಬ್ಯಾಂಕ್ ಖಾತೆ ವಿವರಗಳು ಅಗತ್ಯವಿಲ್ಲ.',
    },
    sections: {
      quickAccess: 'ತ್ವರಿತ ವರ್ಗಗಳು',
      quickAccessSub: 'ಕೇಂದ್ರ ಮತ್ತು ರಾಜ್ಯ ಸರ್ಕಾರದ ಕಲ್ಯಾಣ ಯೋಜನೆಗಳು, ವಿದ್ಯಾರ್ಥಿವೇತನ ಮತ್ತು ನೇಮಕಾತಿಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
      latestOpportunities: 'ಇತ್ತೀಚಿನ ಅವಕಾಶಗಳು',
      closingSoon: 'ಶೀಘ್ರದಲ್ಲೇ ಮುಕ್ತಾಯವಾಗುವವು',
      recommendedSchemes: 'ಶಿಫಾರಸು ಮಾಡಿದ ಯೋಜನೆಗಳು',
      latestJobs: 'ಇತ್ತೀಚಿನ ಸರ್ಕಾರಿ ನೇಮಕಾತಿಗಳು',
      howItWorks: 'ಜನಸಾಥಿ AI ಹೇಗೆ ಕಾರ್ಯನಿರ್ವಹಿಸುತ್ತದೆ',
      communityHeading: 'ಸಮುದಾಯ ಜಾಗೃತಿ ಮತ್ತು ಸ್ಥಳೀಯ ಶಿಬಿರಗಳು',
      aiIntroHeading: 'ಜನಸಾಥಿ AI ಸಹಾಯಕರನ್ನು ಭೇಟಿ ಮಾಡಿ',
    },
    common: {
      viewDetails: 'ವಿವರ ನೋಡಿ',
      applyNow: 'ಈಗ ಅರ್ಜಿ ಸಲ್ಲಿಸಿ',
      save: 'ಉಳಿಸಿ',
      saved: 'ಉಳಿಸಲಾಗಿದೆ',
      officialPortal: 'ಅಧಿಕೃತ ಪೋರ್ಟಲ್',
      demoNote: 'ಪ್ರದರ್ಶನ ಸಾರಾಂಶ',
      deadline: 'ಕೊನೆಯ ದಿನಾಂಕ',
      ongoing: 'ನಿರಂತರವಾಗಿ ಲಭ್ಯ',
      compare: 'ಹೋಲಿಸಿ',
    },
    chatbot: {
      title: 'ಜನಸಾಥಿ AI ಸಹಾಯಕ',
      subtitle: 'ಪರಿಶೀಲಿಸಿದ ಯೋಜನೆಗಳು, ವಿದ್ಯಾರ್ಥಿವೇತನ ಮತ್ತು ಉದ್ಯೋಗ ಸೇವೆಗಳ ಬಗ್ಗೆ ಕೇಳಿ',
      placeholder: 'ಪ್ರಶ್ನೆಯನ್ನು ಟೈಪ್ ಮಾಡಿ (ಉದಾ. ಎಂಜಿನಿಯರಿಂಗ್ ವಿದ್ಯಾರ್ಥಿವೇತನ ಯಾವುದು?)',
      clearChat: 'ತೆರವುಗೊಳಿಸಿ',
      copy: 'ನಕಲಿಸಿ',
      copied: 'ನಕಲಾಗಿದೆ',
      voiceLabel: 'ಧ್ವನಿ ಇನ್‌ಪುಟ್',
      thinking: 'ಜನಸಾಥಿ AI ಪರಿಶೀಲಿಸಿದ ಅವಕಾಶಗಳನ್ನು ಹುಡುಕುತ್ತಿದೆ...',
      retry: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
      errorTitle: 'ಸಹಾಯಕ ಉತ್ತರ ಲಭ್ಯವಿಲ್ಲ',
      recommendedLabel: 'ಪರಿಶೀಲಿಸಿದ ಕ್ಯಾಟಲಾಗ್ ಹೊಂದಾಣಿಕೆಗಳು',
      webCitationsLabel: 'ನೇರ ವೆಬ್ ಉಲ್ಲೇಖಗಳು',
      officialSourceBadge: 'ಅಧಿಕೃತ .gov.in / .nic.in',
      webSourceBadge: 'ವೆಬ್ ಮೂಲ',
      followUpLabel: 'ಮುಂದಿನ ಪ್ರಶ್ನೆಗಳು',
      voiceListening: 'ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತಿದೆ... ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಹೇಳಿ',
      voiceUnsupported: 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಇನ್‌ಪುಟ್ ಬೆಂಬಲಿತವಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ.',
      voiceError: 'ಧ್ವನಿ ಇನ್‌ಪುಟ್ ಪಡೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ಪರಿಶೀಲಿಸಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.',
      privacyNotice: 'ಸೂಕ್ಷ್ಮ ಸಂಖ್ಯೆ/ಇಮೇಲ್ ವಿವರಗಳನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಮರೆಮಾಡಲಾಗಿದೆ. ಆಧಾರ್, ಪ್ಯಾನ್ ಅಥವಾ ಬ್ಯಾಂಕ್ ವಿವರಗಳನ್ನು ಹಂಚಿಕೊಳ್ಳಬೇಡಿ.',
      clearedMessage:
        'ಸಂಭಾಷಣೆಯನ್ನು ತೆರವುಗೊಳಿಸಲಾಗಿದೆ. ಪರಿಶೀಲಿಸಿದ ಸರ್ಕಾರಿ ಯೋಜನೆಗಳು, ವಿದ್ಯಾರ್ಥಿವೇತನ, PMJDY ಅಥವಾ NCS ಉದ್ಯೋಗ ಪೋರ್ಟಲ್ ಬಗ್ಗೆ ಕೇಳಿ.',
      suggestedQuestions: [
        'ಎಂಜಿನಿಯರಿಂಗ್ ವಿದ್ಯಾರ್ಥಿಗಳಿಗೆ ಯಾವ ವಿದ್ಯಾರ್ಥಿವೇತನ ಇದೆ?',
        'PMJDY ಬ್ಯಾಂಕ್ ಖಾತೆಯ ಪ್ರಯೋಜನಗಳೇನು?',
        'NCS ಪೋರ್ಟಲ್‌ನಲ್ಲಿ ಉದ್ಯೋಗ ಹುಡುಕುವುದು ಹೇಗೆ?',
        'AICTE ಪ್ರಗತಿ ವಿದ್ಯಾರ್ಥಿವೇತನದ ಅರ್ಹತೆ ಏನು?',
      ],
    },
  },
};
