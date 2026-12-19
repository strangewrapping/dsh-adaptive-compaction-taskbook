% Stage C / C0: author-side cross-language audit of frozen policy v1 mirror.
% Reads Node-generated trace from dist/policy built from dev.3; compares to MATLAB mirror.
clear variables;
here = fileparts(mfilename('fullpath'));
addpath(fullfile(here, 'lib'));
outDir = fullfile(here, 'results');
ts = jsondecode(fileread(fullfile(outDir, 'ts_policy_trace.json')));
p = sc_params('v1');
W = ts.route.W; O = ts.route.O; model = sc_model();
mismatch = {};
maxQuantDiff = 0;
for i = 1:numel(ts.quant)
  q = ts.quant(i);
  [a, r] = sc_quantized(q.D, W, p);
  maxQuantDiff = max([maxQuantDiff, abs(a - q.alphaTenths), abs(r - q.rhoTenths)]);
  if a ~= q.alphaTenths || r ~= q.rhoTenths
    mismatch{end+1,1} = sprintf('quant i=%d D=%.17g matlab=%d/%d ts=%d/%d', i, q.D, a, r, q.alphaTenths, q.rhoTenths); %#ok<*AGROW>
  end
end
st = sc_init(p);
maxLevelDiff = 0; maxTRDiff = 0;
for i = 1:numel(ts.trace)
  x = ts.trace(i);
  [live, st] = sc_evaluate(st, x.D, W, O, model, p);
  sameLive = live.alphaTenths == x.live.alphaTenths && live.rhoTenths == x.live.rhoTenths && ...
    live.T == x.live.T && live.R == x.live.R && live.temporaryRaised == x.live.temporaryRaised && ...
    live.coldStart == x.live.coldStart && strcmp(live.status, x.live.status);
  maxLevelDiff = max([maxLevelDiff, abs(live.alphaTenths - x.live.alphaTenths), abs(live.rhoTenths - x.live.rhoTenths)]);
  maxTRDiff = max([maxTRDiff, abs(live.T - x.live.T), abs(live.R - x.live.R)]);
  if ~sameLive
    mismatch{end+1,1} = sprintf('live i=%d D=%.17g', i, x.D);
  end
  st = sc_settle(st, x.D, W, O, model, p, 1, 0, true);
  sameState = st.alphaTenths == x.settled.alphaTenths && st.rhoTenths == x.settled.rhoTenths && ...
    st.temp == x.settled.temporaryRaised && ...
    st.validCount == x.settled.validCompletedCount && st.eligibleCount == x.settled.eligibleCount && ...
    (st.validCount - st.eligibleCount) == x.settled.excludedLowCount;
  if ~sameState
    mismatch{end+1,1} = sprintf('settled i=%d D=%.17g matlab=%d/%d valid=%d elig=%d ts=%d/%d valid=%d elig=%d', ...
      i, x.D, st.alphaTenths, st.rhoTenths, st.validCount, st.eligibleCount, ...
      x.settled.alphaTenths, x.settled.rhoTenths, x.settled.validCompletedCount, x.settled.eligibleCount);
  end
  maxLevelDiff = max([maxLevelDiff, abs(st.alphaTenths - x.settled.alphaTenths), abs(st.rhoTenths - x.settled.rhoTenths)]);
end
report = struct('stage','C0-author-cross-language-audit','matlabVersion',version, ...
  'policy','policy-spec-v1','quantCases',numel(ts.quant),'trajectoryTasks',numel(ts.trace), ...
  'maxQuantizedLevelDiff',maxQuantDiff,'maxStateLevelDiffTenths',maxLevelDiff, ...
  'maxTRDiffTokens',maxTRDiff,'mismatchCount',numel(mismatch),'mismatches',{mismatch}, ...
  'note','Author-side mirror comparison on valid normal tasks; not independent approval and not a review of unimplemented v2 candidates.');
fid = fopen(fullfile(outDir, 'policy_audit_matlab_ts.json'), 'w');
fwrite(fid, jsonencode(report, 'PrettyPrint', true), 'char'); fclose(fid);
fprintf('AUDIT quant=%d trace=%d maxLevelDiff=%g maxTRDiff=%g mismatches=%d\n', ...
  numel(ts.quant), numel(ts.trace), maxLevelDiff, maxTRDiff, numel(mismatch));
if ~isempty(mismatch), fprintf('%s\n', mismatch{:}); end
