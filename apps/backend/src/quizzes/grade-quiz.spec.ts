import { BadRequestException } from "@nestjs/common";
import {
  answersFromChoiceIds,
  checkAnswers,
  gradeQuiz,
  type QuizQuestionToGrade,
} from "./grade-quiz.js";

// Question 10: single, right choice 101. Question 20: multiple, right choices 201 and 202.
// Question 30: single, right choice 302.
const QUESTIONS: QuizQuestionToGrade[] = [
  {
    id: 10,
    type: "single",
    choices: [
      { id: 101, isCorrect: true },
      { id: 102, isCorrect: false },
    ],
  },
  {
    id: 20,
    type: "multiple",
    choices: [
      { id: 201, isCorrect: true },
      { id: 202, isCorrect: true },
      { id: 203, isCorrect: false },
    ],
  },
  {
    id: 30,
    type: "single",
    choices: [
      { id: 301, isCorrect: false },
      { id: 302, isCorrect: true },
    ],
  },
];

// The list of errors of the 400 thrown by `run`
function errorsOf(run: () => unknown): string[] {
  try {
    run();
  } catch (error) {
    if (error instanceof BadRequestException) {
      return (error.getResponse() as { message: string[] }).message;
    }
    throw error;
  }
  throw new Error("No error thrown");
}

describe("gradeQuiz", () => {
  it("gives 100 when every question is right", () => {
    const answers = [
      { questionId: 10, choiceIds: [101] },
      { questionId: 20, choiceIds: [202, 201] },
      { questionId: 30, choiceIds: [302] },
    ];
    expect(gradeQuiz(QUESTIONS, answers)).toEqual({
      correctCount: 3,
      totalQuestions: 3,
      score: 100,
      missedQuestionIds: [],
    });
  });

  it("counts a multiple question wrong when a right choice is missing or a wrong one is added", () => {
    const missing = [
      { questionId: 10, choiceIds: [101] },
      { questionId: 20, choiceIds: [201] },
      { questionId: 30, choiceIds: [302] },
    ];
    expect(gradeQuiz(QUESTIONS, missing)).toMatchObject({
      correctCount: 2,
      missedQuestionIds: [20],
    });

    const extra = [
      { questionId: 10, choiceIds: [101] },
      { questionId: 20, choiceIds: [201, 202, 203] },
      { questionId: 30, choiceIds: [302] },
    ];
    expect(gradeQuiz(QUESTIONS, extra).correctCount).toBe(2);
  });

  it("rounds the score down: 2 out of 3 gives 66", () => {
    const answers = [
      { questionId: 10, choiceIds: [101] },
      { questionId: 20, choiceIds: [201, 202] },
      { questionId: 30, choiceIds: [301] },
    ];
    expect(gradeQuiz(QUESTIONS, answers).score).toBe(66);
  });

  it("gives 0 when every question is wrong", () => {
    const answers = [
      { questionId: 10, choiceIds: [102] },
      { questionId: 20, choiceIds: [203] },
      { questionId: 30, choiceIds: [301] },
    ];
    expect(gradeQuiz(QUESTIONS, answers)).toEqual({
      correctCount: 0,
      totalQuestions: 3,
      score: 0,
      missedQuestionIds: [10, 20, 30],
    });
  });
});

describe("answersFromChoiceIds", () => {
  it("groups the saved choices by question, and grades them like the sent answers", () => {
    const answers = answersFromChoiceIds(QUESTIONS, [302, 201, 101]);
    expect(answers).toEqual([
      { questionId: 10, choiceIds: [101] },
      { questionId: 20, choiceIds: [201] },
      { questionId: 30, choiceIds: [302] },
    ]);
    expect(gradeQuiz(QUESTIONS, answers).missedQuestionIds).toEqual([20]);
  });
});

describe("checkAnswers", () => {
  it("accepts one answer per question with its own choices", () => {
    expect(() =>
      checkAnswers(QUESTIONS, [
        { questionId: 10, choiceIds: [102] },
        { questionId: 20, choiceIds: [201, 203] },
        { questionId: 30, choiceIds: [301] },
      ]),
    ).not.toThrow();
  });

  it("refuses a question without answer, a foreign choice and two choices on a single question", () => {
    expect(
      errorsOf(() =>
        checkAnswers(QUESTIONS, [
          { questionId: 10, choiceIds: [101, 102] },
          { questionId: 20, choiceIds: [201, 999] },
          { questionId: 30, choiceIds: [] },
        ]),
      ),
    ).toEqual([
      "Question 1 : une seule réponse est possible",
      "Question 2 : un choix n'appartient pas à cette question",
      "Question 3 : choisissez au moins une réponse",
    ]);
  });

  it("refuses a choice of another question of the same quiz", () => {
    expect(
      errorsOf(() =>
        checkAnswers(QUESTIONS, [
          { questionId: 10, choiceIds: [302] },
          { questionId: 20, choiceIds: [201] },
          { questionId: 30, choiceIds: [302] },
        ]),
      ),
    ).toEqual(["Question 1 : un choix n'appartient pas à cette question"]);
  });

  it("refuses a missing question, an unknown question and a question answered twice", () => {
    expect(
      errorsOf(() =>
        checkAnswers(QUESTIONS, [
          { questionId: 10, choiceIds: [101] },
          { questionId: 10, choiceIds: [102] },
          { questionId: 99, choiceIds: [101] },
        ]),
      ),
    ).toEqual([
      "La question 10 a reçu plusieurs réponses",
      "La question 99 n'appartient pas à ce QCM",
      "Question 2 : choisissez au moins une réponse",
      "Question 3 : choisissez au moins une réponse",
    ]);
  });
});
