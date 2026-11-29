import { BadRequestException } from "@nestjs/common";

// A question of the quiz as saved in the database, in the order shown to the student
export type QuizQuestionToGrade = {
  id: number;
  type: "single" | "multiple";
  choices: { id: number; isCorrect: boolean }[];
};

// What the student sent for one question: the ids of the checked choices
export type SubmittedAnswer = { questionId: number; choiceIds: number[] };

export type QuizGrade = {
  correctCount: number;
  totalQuestions: number;
  // Percentage of right questions, rounded down (2 out of 3 = 66, not 67)
  score: number;
};

// Checks that the answers match the quiz: every question answered once, only with its own choices,
// one choice for a "single" question. Collects every error, then throws a 400.
export function checkAnswers(questions: QuizQuestionToGrade[], answers: SubmittedAnswer[]): void {
  const errors: string[] = [];
  const questionIds = new Set(questions.map((question) => question.id));

  // An answer to a question that is not in this quiz (or sent twice)
  const seen = new Set<number>();
  for (const answer of answers) {
    if (!questionIds.has(answer.questionId)) {
      errors.push(`La question ${answer.questionId} n'appartient pas à ce QCM`);
    } else if (seen.has(answer.questionId)) {
      errors.push(`La question ${answer.questionId} a reçu plusieurs réponses`);
    }
    seen.add(answer.questionId);
  }

  questions.forEach((question, index) => {
    // The student counts from 1
    const label = `Question ${index + 1}`;
    const answer = answers.find((item) => item.questionId === question.id);
    if (!answer || answer.choiceIds.length === 0) {
      errors.push(`${label} : choisissez au moins une réponse`);
      return;
    }
    const choiceIds = new Set(question.choices.map((choice) => choice.id));
    if (answer.choiceIds.some((choiceId) => !choiceIds.has(choiceId))) {
      errors.push(`${label} : un choix n'appartient pas à cette question`);
    }
    if (question.type === "single" && answer.choiceIds.length > 1) {
      errors.push(`${label} : une seule réponse est possible`);
    }
  });

  if (errors.length > 0) {
    throw new BadRequestException(errors);
  }
}

// Computes the grade of answers already checked by checkAnswers.
// A question is right when the checked choices are exactly its right choices: all of them, and
// nothing else (a "multiple" question with one right choice missing, or one wrong choice
// added, is wrong).
export function gradeQuiz(questions: QuizQuestionToGrade[], answers: SubmittedAnswer[]): QuizGrade {
  let correctCount = 0;
  for (const question of questions) {
    const checked = new Set(answers.find((item) => item.questionId === question.id)?.choiceIds);
    const isRight = question.choices.every((choice) => choice.isCorrect === checked.has(choice.id));
    if (isRight) {
      correctCount++;
    }
  }

  const totalQuestions = questions.length;
  const score = totalQuestions === 0 ? 0 : Math.floor((correctCount * 100) / totalQuestions);
  return { correctCount, totalQuestions, score };
}
