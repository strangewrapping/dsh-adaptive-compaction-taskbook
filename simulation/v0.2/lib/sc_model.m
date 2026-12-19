function model = sc_model(varargin)
%SC_MODEL Frozen M0 synthetic model, optionally modified by an X-family ID.
%   X-family is external-assumption sensitivity only, never a guardrail.

model = struct('W', 1048576, 'O', 256000, 'H', 65536, ...
  'baselineTokens', 28000, 'chunkTarget', 10000, ...
  'summaryBaseTokens', 500, 'summaryGamma', 0.055, 'framingTokens', 320, ...
  'maxSummaryTokens', 48000, 'summaryInstructionTokens', 420, ...
  'cacheReadPrice', 0.28, 'cacheBaseShare', 0.30, 'cachePressureGain', 0.50, ...
  'cacheShareCap', 0.85, 'carryWeight', 1.0, 'summaryWeight', 1.0, ...
  'summaryScale', 1.0, 'demandVariant', 'base', 'xId', 'M0');

if nargin == 0, return; end
x = varargin{1};
model.summaryScale = x.summaryScale;
model.cacheReadPrice = x.cacheReadPrice;
model.chunkTarget = x.chunkTarget;
model.demandVariant = x.demandVariant;
model.xId = x.id;
end
