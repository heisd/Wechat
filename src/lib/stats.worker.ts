import {analyze} from './data';
self.onmessage=({data})=>self.postMessage(analyze(data.rows,data.names));
