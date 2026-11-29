// Quiz types, shared by Server and Client Components (no server-only import here)

export interface QuizChoice {
  id: number;
  text: string;
  isCorrect: boolean;
}

export interface QuizQuestion {
  id: number;
  text: string;
  type: "single" | "multiple";
  position: number;
  choices: QuizChoice[];
}

// A quiz with its right answers, as GET .../quiz returns it to an admin
export interface QuizWithAnswers {
  id: number;
  title: string | null;
  passThreshold: number;
  questions: QuizQuestion[];
}

// Template offered to the admins, served from apps/frontend/public
export const QUIZ_TEMPLATE_URL = "/modele-qcm.json";

// A quiz as a student receives it (GET .../quiz/take): no isCorrect in the choices
export interface QuizToTake {
  id: number;
  title: string | null;
  passThreshold: number;
  // Did the logged-in student already pass it?
  passed: boolean;
  questions: {
    id: number;
    text: string;
    type: "single" | "multiple";
    choices: { id: number; text: string }[];
  }[];
}

// Result of an attempt, computed by the API (POST .../quiz/attempts)
export interface AttemptResult {
  attemptId: number;
  score: number;
  passThreshold: number;
  passed: boolean;
  correctCount: number;
  totalQuestions: number;
  // The wrong questions, numbered from 1 (the right answers are never sent)
  missedQuestions: MissedQuestion[];
}

export interface MissedQuestion {
  number: number;
  text: string;
}

// The last attempt of the logged-in student (GET .../quiz/attempts/last)
export interface LastAttempt extends AttemptResult {
  submittedAt: string;
}
