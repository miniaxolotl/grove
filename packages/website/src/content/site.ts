export const positioning = {
  title: "Grove | Your AI notebook",
  description:
    "An AI notebook for study and thoughtful work. Keep notes, PDFs and short recordings together, ask source-linked questions and listen back. Start free.",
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
      "Proposed note edits and notebook changes are previews. Review the changes and choose the explicit save or apply action before Grove writes them. Asking a question does not authorize a change.",
  },
  {
    question: "Is my notebook private?",
    answer:
      "Your notes belong to your account. Grove uses service providers to store notes and provide search and answers; private does not mean end-to-end encrypted. The Privacy Policy explains how your information is handled.",
  },
  {
    question: "Can I undo a deletion?",
    answer:
      "Deletion hides the note and its history and has no ordinary Undo or restore. Use Archive when you want to put a note away but may need it again.",
  },
  {
    question: "What if an answer misses something?",
    answer:
      "Open the citations and check the evidence. You can choose exact notes in Sources and ask a narrower question. A cited answer is not a guarantee that the whole notebook was read or that every statement is correct.",
  },
  {
    question: "Is there a browser extension?",
    answer:
      "Yes. Add Grove from the Chrome Web Store, Firefox Add-ons or Microsoft Edge Add-ons. Save notes from any tab and search your library from the panel. Basic spelling and grammar run on your device. Optional enhanced checks send one paragraph to Grove’s private checker with separate site permission; sentence-level AI rewrites need explicit consent and a separate connection permission.",
  },
  {
    question: "Can I run Grove on my own server?",
    answer:
      "Yes. Grove is open source. The self-hosting guide covers the separate infrastructure and provider configuration; creating a Cloud account does not set up a self-hosted server.",
  },
];
