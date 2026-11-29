import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsPositive,
  ValidateNested,
} from "class-validator";

// The answer to one question: the ids of the checked choices
export class AnswerDto {
  @IsInt()
  @IsPositive()
  questionId!: number;

  // ArrayUnique: the same choice checked twice makes no sense (and would break the database key)
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsInt({ each: true })
  choiceIds!: number[];
}

// Body of POST .../quiz/attempts
export class SubmitAttemptDto {
  // ValidateNested + Type: each item is turned into an AnswerDto and checked with its rules
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AnswerDto)
  answers!: AnswerDto[];
}
