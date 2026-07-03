module.exports = function (req, res, next) {
  // Extract workspaceId from headers (in a real app, this would be extracted from the JWT)
  const workspaceId = req.headers['x-workspace-id'];
  
  if (workspaceId) {
    req.workspaceId = workspaceId;
  }
  
  // We don't block if there's no workspaceId for now, to preserve backwards compatibility
  next();
};
