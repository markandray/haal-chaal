// A made-up family, shown until someone sets up their own.
export const sampleProfile = {
  elder: "Nani",
  caller: "Asha",
  language: "hi-IN",
  familyLanguage: "en-IN",
  question: "What is she cooking these days?",
  message: "I got the new job!",
  phone: "",
};

export const sampleTranscript = [
  { role: "agent", text: "नमस्ते नानी! मैं हाल-चाल हूँ, एक AI सहायक। आशा ने आपका हाल पूछने को कहा है, और हमारी बात आशा तक पहुँचेगी। क्या अभी दो मिनट बात हो सकती है?", translated: "Namaste Nani! I'm Haal-Chaal, an AI assistant. Asha asked me to find out how you are, and I'll share our chat with Asha. Can we talk for two minutes?" },
  { role: "elder", text: "हाँ हाँ, बोलो बेटा। मैं तो बस धूप में बैठी हूँ।", translated: "Yes, yes, go on, dear. I'm just sitting in the sun." },
  { role: "agent", text: "वाह, सर्दियों की धूप का मज़ा ही अलग है। आजकल रसोई में क्या ख़ास बन रहा है?", translated: "Lovely, there's nothing like winter sun. What's cooking in your kitchen these days?" },
  { role: "elder", text: "कल गाजर का हलवा बनाया था। आशा को बहुत पसंद है, पर यहाँ खाने वाला कोई है ही नहीं।", translated: "I made gajar halwa yesterday. Asha loves it, but there's nobody here to eat it." },
  { role: "agent", text: "आशा को यह सुनकर अच्छा लगेगा। और एक ख़ुशख़बरी है, आशा की नई नौकरी पक्की हो गई है!", translated: "Asha will be happy to hear that. And there's good news: Asha got the new job!" },
  { role: "elder", text: "अरे वाह! भगवान भला करे। पहली तनख़्वाह से मेरे लिए कुछ मत लाना, बस ख़ुद आ जाना।", translated: "Oh, wonderful! God bless. Don't bring me anything from your first salary, just come yourself." },
  { role: "agent", text: "यह बात आशा तक ज़रूर पहुँचेगी। आशा से कुछ और कहना है?", translated: "I'll make sure Asha hears that. Is there anything else you'd like to say to Asha?" },
  { role: "elder", text: "बस इतना कि रविवार को फ़ोन कर ले। हलवे की विधि पूछ रही थी, वो बता दूँगी।", translated: "Just that she should phone me on Sunday. She was asking for the halwa recipe, I'll tell her." },
  { role: "agent", text: "ज़रूर। आपसे बात करके बहुत अच्छा लगा नानी। अपना ख़याल रखिए, नमस्ते!", translated: "Of course. It was lovely talking to you, Nani. Take care, namaste!" },
];

export const sampleLetter = {
  id: "sample",
  source: "sample",
  elder: "Nani",
  caller: "Asha",
  language: "hi-IN",
  quote: "पहली तनख़्वाह से मेरे लिए कुछ मत लाना, बस ख़ुद आ जाना।",
  quoteTranslated: "Don't bring me anything from your first salary, just come yourself.",
  summary: [
    "Nani was sitting in the winter sun.",
    "She made gajar halwa yesterday, but had nobody to share it with.",
    "She was delighted about your new job.",
  ],
  reason: "Ask for the gajar halwa recipe. She's ready to teach you.",
  urgency: "today",
  transcript: sampleTranscript,
};
