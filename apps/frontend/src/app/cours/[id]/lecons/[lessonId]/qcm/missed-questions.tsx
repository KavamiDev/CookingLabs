import type { MissedQuestion } from "@/app/_service/quizzes/service";

// The wrong questions of an attempt. Used on the result screen and on the lesson page.
// Only the questions: the right answers are not shown, the student must find them again.
export function MissedQuestions({ questions }: { questions: MissedQuestion[] }) {
  if (questions.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium">
        Question{questions.length > 1 ? "s" : ""} ratée{questions.length > 1 ? "s" : ""} :
      </p>
      <ul className="list-disc pl-5">
        {questions.map((question) => (
          <li key={question.number}>
            Question {question.number} : {question.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
