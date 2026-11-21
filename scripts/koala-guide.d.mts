// Types of scripts/koala-guide.mjs, for the guide's test in packages/contracts.
import type { KoalaGuideChapter } from "../packages/contracts/src/koala-guide.ts";

export declare const GUIDE_DIR: string;
export declare const GUIDE_MODULE: string;
export declare function readGuideChapters(dir?: string): KoalaGuideChapter[];
export declare function renderGuideModule(chapters: readonly KoalaGuideChapter[]): string;
