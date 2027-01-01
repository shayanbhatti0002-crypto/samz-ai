import { isImageRequestText } from "./intent";
import { fixRequestWords } from "./spelling";
import { askedFile } from "../client/make-file";

const MAKE = /\b(bana\w*|bna\w*|make|create|generate|design|likh\w*|write|draw|tayar|taiyar|ready)\b/;
const THING = /\b(pdf|excel|xlsx?|spreadsheet|word|docx?|pptx?|powerpoint|slides?|presentation|file|document|game|website|web ?page|calculator|code|program|email|letter|application|resume|cv|essay|assignment|notes|report|poster|logo|table|list|chart|picture|pic|photo|image|tasveer)\b/;
// other work that is better read than heard: looking something up, solving, a detailed write-up
const WORK = /\b(search|google|research|solve|summary|summari[sz]e)\b|\bhal (kar|kr)\w*|\b(detail|tafseel)\b.*\b(bata\w*|samjha\w*|likh\w*|do|de)\b/;
const REFUSED = /\b(mat|don'?t|nahi)\b/;
const QUESTION = /\b(how|kaise|kesy|kese|kyun|why|kya hai|what is|mat|don'?t|nahi)\b/;

/** In SoulTalk: is this a job that belongs in the text chat (a picture, a file, code, something long to read)? */
export function isMakeRequest(text: string): boolean {
  const t = fixRequestWords(text).toLowerCase().trim();
  if (REFUSED.test(t)) return false;
  if (WORK.test(t)) return true;
  if (QUESTION.test(t)) return false;
  return isImageRequestText(t) || askedFile(t) !== null || (MAKE.test(t) && THING.test(t));
}
