'use strict';
const express = require('express');
const { ApiError } = require('./validation');
const { createInformationService } = require('../official/information');
const resources = {programmes:'programme','programme-fees':'indicative_fee','fee-groups':'fee_group',scholarships:'scholarship_information','financial-assistance':'financial_assistance'};
function parse(query) {
  const allowed = ['mode','programmeId','studentCategory','studyVariant','intakeId','search'];
  if (Object.keys(query).some(k => !allowed.includes(k)) || query.mode !== 'official') throw new ApiError(400,'INVALID_INPUT','Select official mode and supported information filters.');
  const out={};
  for (const key of ['programmeId','studyVariant','intakeId']) if (query[key] !== undefined) {
    if (typeof query[key] !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9:_-]{0,119}$/.test(query[key])) throw new ApiError(400,'INVALID_INPUT','Invalid information selector.');
    out[key]=query[key];
  }
  if (query.studentCategory !== undefined) {
    if (!['Malaysian','international'].includes(query.studentCategory)) throw new ApiError(400,'INVALID_INPUT','Select Malaysian or international.');
    out.studentCategory=query.studentCategory;
  }
  if (query.search !== undefined && (typeof query.search !== 'string' || query.search.length > 100 || /[\u0000-\u001f]/.test(query.search))) throw new ApiError(400,'INVALID_INPUT','Search must contain at most 100 characters.');
  return out;
}
function createInformationRouter(reader) {
  const router=express.Router();const service=createInformationService(reader);
  for (const [resource,kind] of Object.entries(resources)) router.get('/'+resource,async (request,response) => {
    const params=parse(request.query);const result=await service(kind,params);
    if (result.status==='available' && request.query.search) {
      const term=request.query.search.trim().toLowerCase();
      result.records=result.records.filter(r => [r.data.name,r.data.title,...(r.data.aliases||[])].some(s => typeof s==='string' && s.toLowerCase().includes(term)));
      // An empty search is an empty result, never a substitute programme.
    }
    response.json(result);
  });
  return router;
}
module.exports={createInformationRouter};
