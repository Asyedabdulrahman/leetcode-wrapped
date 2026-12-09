export interface Instructor {
  id: string;
  name: string;
  subtitle?: string;
  image?: string;
}

export const INSTRUCTORS: Instructor[] = [
  { id: "hareesh", name: "Hareesh Rajendran", subtitle: "DSA & Problem Solving", image: "/instructors/hareesh.webp" },
  { id: "striver", name: "Striver", subtitle: "takeUforward", image: "/instructors/striver.webp" },
  { id: "love-babbar", name: "Love Babbar", subtitle: "CodeHelp", image: "/instructors/love-babbar.webp" },
  { id: "codewithmik", name: "CodeWithMik", subtitle: "codestorywithMIK", image: "/instructors/codewithmik.webp" },
  { id: "neetcode", name: "NeetCode", subtitle: "NeetCode.io" },
  { id: "self-taught", name: "Self-Taught", subtitle: "Docs & Practice" },
];
