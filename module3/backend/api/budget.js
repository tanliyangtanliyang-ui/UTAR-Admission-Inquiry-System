
'use strict';

const express = require('express');
const { ApiError } = require('./validation');
const {
  planProgrammeBudget, planPostgraduateBudget, BudgetInputError
} = require('../finance/budget-planner');

function createBudgetRouter({ plan = planProgrammeBudget } = {}) {
  const router = express.Router();

  const json = express.json({
    limit: '16kb',
    strict: true,
    inflate: false
  });

  function expectJSON(request, _response, next) {
    const contentType = request
      .get('content-type')
      ?.split(';', 1)[0]
      .trim()
      .toLowerCase();

    if (contentType !== 'application/json') {
      return next(
        new ApiError(
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          'Use Content-Type: application/json.'
        )
      );
    }

    return next();
  }

  router.get('/planning-capabilities',(request,response,next)=>{
    const q=request.query;
    if(q.mode!=='academic_reference'||Object.keys(q).some(k=>!['mode','offeringId'].includes(k))||(q.offeringId!==undefined&&(typeof q.offeringId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,119}$/.test(q.offeringId))))return next(new ApiError(400,'INVALID_INPUT','Use academic reference mode and an optional exact offering identifier.'));
    try{return response.json(require('../finance/postgraduate-planning').planningCapabilities(q.offeringId));}catch(error){return next(error);}
  });
  for(const [path,planner]of [['/programme-budget',plan],['/postgraduate-budget',planPostgraduateBudget]])router.post(
    path,
    expectJSON,
    json,
    (request, response, next) => {
      if (Object.keys(request.query).length > 0) {
        return next(
          new ApiError(
            400,
            'INVALID_INPUT',
            'Budget planning does not accept query parameters.'
          )
        );
      }

      try {
        const result = planner(request.body);
        return response.json(result);
      } catch (error) {
        if (
          error instanceof BudgetInputError
        ) {
          return next(
            new ApiError(
              400,
              'INVALID_INPUT',
              'Invalid budget inputs. Check the selected programme and planning assumptions.'
            )
          );
        }

        return next(error);
      }
    }
  );

  return router;
}

module.exports = { createBudgetRouter };
