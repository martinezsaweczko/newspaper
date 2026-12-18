/** [filename, masthead, tagline, tone] */
export type SampleEdition = [file: string, masthead: string, tagline: string, tone: number];
export declare function makeSamplePdf(edition: SampleEdition, index?: number): Buffer;
/** [filename, title, cover lines, tone] */
export type SampleMagazine = [file: string, title: string, lines: string[], tone: number];
export declare function makeSampleMagazine(magazine: SampleMagazine, index?: number): Buffer;
