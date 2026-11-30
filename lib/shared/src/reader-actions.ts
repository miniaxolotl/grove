import { z } from "zod";

export enum ReaderCommand {
  Search = "search",
  Outline = "outline",
  Help = "help",
}

export const readerCommandSchema = z.enum(ReaderCommand);
