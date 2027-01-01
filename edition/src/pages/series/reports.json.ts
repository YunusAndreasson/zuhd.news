import { reports } from '../../lib/compare-data'
/** Our reports that name each series, for the comparison on the data page. */
export const GET = () => Response.json(reports)
