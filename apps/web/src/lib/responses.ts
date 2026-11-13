import 'server-only';
import {z} from 'zod';
import {deterministicText,openAIText} from '@koala/models';
export function initialTokenLimit(){
 return z.coerce.number().int().min(0).max(1_000_000_000).parse(process.env.MODEL_MONTHLY_TOKEN_LIMIT??1_000_000);
}
export function responseModel(){
 if(process.env.KOALA_TEST_MODELS==='1'&&process.env.NODE_ENV!=='production')return deterministicText({delayMs:30});
 return openAIText({baseUrl:process.env.MODEL_BASE_URL,apiKey:process.env.MODEL_API_KEY,standard:process.env.MODEL_STANDARD,advanced:process.env.MODEL_ADVANCED});
}
