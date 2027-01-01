import { measures, seriesById } from '../lib/measures'
export const GET = () => Response.json(seriesById(measures))
