import { IsOptional, IsString } from "class-validator";
import { ImportLessonDto } from "./import-lesson.dto.js";

// Text fields of the edit form (multipart): the title, with the same rules as the import,
// and the HTML of the text area. A .html file sent with them replaces this HTML.
export class UpdateLessonDto extends ImportLessonDto {
  // Its size is limited by multer (fieldSize), like the file
  @IsOptional()
  @IsString({ message: "Le contenu doit être un texte" })
  htmlContent?: string;
}
