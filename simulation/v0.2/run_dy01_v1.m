% Stage C / C0: execute frozen DY-01 fixture on MATLAB v1 mirror.
clear variables;
here = fileparts(mfilename('fullpath')); addpath(fullfile(here, 'lib'));
outDir = fullfile(here, 'results'); if ~exist(outDir, 'dir'), mkdir(outDir); end
r = sc_dy01(sc_params('v1'));
report = struct('stage','C0-author-dynamics-fixture','matlabVersion',version,'policy','policy-spec-v1','result',r);
fid = fopen(fullfile(outDir, 'dy01_matlab_v1.json'), 'w');
fwrite(fid, jsonencode(report, 'PrettyPrint', true), 'char'); fclose(fid);
fprintf('DY01_V1 eligible=%d alpha=%d/%d rho=%d/%d T=%g->%g->%g R=%g->%g->%g intraUp=%d cancelGuard=%d\n', ...
  r.eligible, r.peakAlpha, r.cooledAlpha, r.peakRho, r.cooledRho, r.peakT, r.cooledT, r.intraUpT, ...
  r.peakR, r.cooledR, r.intraUpR, r.intraUp, r.guardNoSideEffectOnCancel);
