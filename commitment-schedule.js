(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.CommitmentSchedule=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  function cents(value){
    var text=String(value==null?'':value).trim().replace(/[$,]/g,'');
    if(!/^\d+(?:\.\d{1,2})?$/.test(text))throw Error('Enter a positive dollar amount with no more than two decimal places.');
    var parts=text.split('.'),n=Number(parts[0])*100+Number((parts[1]||'').padEnd(2,'0'));
    if(!Number.isSafeInteger(n)||n<=0||n>1e14)throw Error('Enter a positive payment amount.');return n;
  }
  function year(value){var m=/^(?:FY)?\s*(\d{2}|\d{4})$/i.exec(String(value||'').trim());if(!m)throw Error('Enter a fiscal year such as 2027.');var y=Number(m[1]);if(m[1].length===2)y+=2000;if(y<2000||y>2100)throw Error('Fiscal year must be between 2000 and 2100.');return y;}
  function validate(rows,total){
    if(!Array.isArray(rows)||!rows.length||rows.length>100)throw Error('Add between 1 and 100 projected payments.');
    var plan=rows.map(function(row,i){
      if(!row||typeof row!=='object')throw Error('Invalid payment row.');
      var fy=year(row.fy),amount=cents(row.amount),date=String(row.date||'').trim(),type=String(row.type||'').trim();
      if(type.length>120)throw Error('Payment type is too long.');
      if(date){var d=new Date(date+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date)throw Error('Payment '+(i+1)+': enter a valid date or leave it blank.');if((d.getUTCMonth()>=6?d.getUTCFullYear()+1:d.getUTCFullYear())!==fy)throw Error('Payment '+(i+1)+': the date does not fall in the selected MIT fiscal year.');}
      return {fy:'FY'+fy,amount:amount/100,date:date,type:type};
    });
    if(plan.reduce(function(sum,row){return sum+cents(row.amount);},0)!==cents(total))throw Error('The payment schedule must add up to the total amount committed.');
    return plan;
  }
  function split(total,start,years){var amount=cents(total),first=year(start),count=Number(years);if(!Number.isInteger(count)||count<1||count>100||first+count-1>2100)throw Error('Enter a start FY and 1–100 commitment years.');var base=Math.floor(amount/count);if(base<1)throw Error('The amount is too small to split across these years.');return Array.from({length:count},function(_,i){return {fy:'FY'+(first+i),amount:(base+(i===count-1?amount-base*count:0))/100,date:'',type:''};});}
  return {cents:cents,year:year,validate:validate,split:split};
});
