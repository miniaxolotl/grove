export const positioning = {
  title: "Grove | Your AI notebook",
  description:
    "Keep notes, PDFs and short recordings together. Ask questions, check the linked notes and listen back. Start free with Grove.",
  shareText: "Keep your notes in one place. Find them again with Grove.",
  imageAlt:
    "Grove. Your notes, in one place. Write, organize and find them again.",
} as const;

export const navigation = [
  { label: "Features", href: "/#features" },
  { label: "Pricing", href: "/pricing" },
  { label: "Integrations", href: "/install" },
  { label: "Docs", href: "/docs" },
];

export const faqs = [
  {
    question: "Will Ask change my notes without asking?",
    answer:
      "No. Ask shows proposed changes first. You choose whether to save or apply them.",
  },
  {
    question: "Is my notebook private?",
    answer:
      "Your notes belong to your account. Grove stores and processes them for search and answers; they aren’t end-to-end encrypted. The Privacy Policy explains how your information is handled.",
  },
  {
    question: "Can I undo a deletion?",
    answer:
      "No. Deletion hides the note and its history and can’t be undone here. Archive notes you might want later.",
  },
  {
    question: "What if an answer misses something?",
    answer:
      "Answers can miss things. Check the linked notes, choose exact Sources or ask a narrower question. Citations don’t guarantee a complete or correct answer.",
  },
  {
    question: "Is there a browser extension?",
    answer:
      "Yes, for Chrome, Firefox and Edge. Save notes, search your library and check writing from any tab. Basic checks stay on your device; enhanced checks and AI rewrites need permission.",
  },
  {
    question: "Can I run Grove on my own server?",
    answer:
      "Yes. Grove is open source. See the self-hosting guide to run your own server.",
  },
];
