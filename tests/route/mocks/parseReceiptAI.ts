// what the AI "read" from the email — set by the test
export const read:{text:any;pdf:any}={text:null,pdf:null};
export async function parseReceiptText(){return {is_receipt:true,date:"",store:"",items:"",total:0,receipt_no:"",job:"",card_last4:"",confidence:.95,...read.text}}
export async function parseReceiptAI(){return {date:"",store:"",items:"",total:0,receipt_no:"",orig_receipt_no:"",codes:"",all_items:"",job:"",card_last4:"",confidence:.95,box:{x:0,y:0,w:1,h:1},...read.pdf}}
