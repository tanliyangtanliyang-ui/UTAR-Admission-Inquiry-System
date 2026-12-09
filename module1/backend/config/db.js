'use strict';
// Academic integration deliberately has no database connector or credential fallback.
function createDatabaseConnector(){throw new Error('Database access is disabled in the academic integration profile.');}
module.exports=Object.freeze({createDatabaseConnector});
