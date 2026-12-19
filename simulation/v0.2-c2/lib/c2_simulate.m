function [r, taskLog, events] = c2_simulate(tasks, strategy, p, model, targetTasks)
%C2_SIMULATE Instrumented M0 simulation for official/v1/D1/F3-057/PTPP.
% PTPP uses semantic X: alpha_eff/T_eff are decision-only overrides; persistent
% D1 state is never written by protection. Latch is reset at every task end.
if nargin < 5, targetTasks = []; end
W = model.W; O = model.O; H = model.H;
Tref = min(floor(0.80 * W), W - O - H);
Tprot = min(floor(W * 700 / 1000), W - O - H);
trackEvents = ~isempty(targetTasks);
events = struct('taskIndex',{},'taskCallIndex',{},'gBefore',{},'alphaBefore',{},'rhoBefore',{}, ...
  'tempBefore',{},'Pbefore',{},'Pafter',{},'Tbase',{},'Rbase',{},'Teffective',{},'Reffective',{}, ...
  'alphaPersistent',{},'rhoPersistent',{},'tempPersistent',{},'overlayActive',{},'latchAfter',{}, ...
  'summariesHere',{});
taskLog = struct('taskIndex',{},'D',{},'chunks',{},'summaries',{},'interrupted',{}, ...
  'firstSummaryCallIndex',{},'firstSummaryPbefore',{},'firstSummaryPafter',{}, ...
  'firstSummaryTbase',{},'firstSummaryTeffective',{},'firstSummaryR',{}, ...
  'firstSummaryOverlay',{},'firstSummaryLatch',{},'firstSummaryG',{}, ...
  'firstSummaryAlphaPersist',{},'firstSummaryRhoPersist',{},'firstSummaryTempPersist',{});
if ~strcmp(strategy,'official')
  st = sc_init(p);
end
nodes = zeros(1,0);
totalCost=0; carryCost=0; summaryCost=0; summaries=0; calls=0; pressureArea=0;
interruptedTasks=0; truncatedNoRange=0; highT=0; highR=0; highPoints=0; highRMin=inf; highRMax=-inf;
for ti = 1:numel(tasks)
  g=0; interrupted=false; taskSummaries=0; latch=false;
  chunks = tasks(ti).weights * tasks(ti).D;
  chunks(end) = tasks(ti).D - sum(chunks(1:end-1));
  firstCall=NaN; firstPb=NaN; firstPa=NaN; firstTb=NaN; firstTe=NaN; firstR=NaN;
  firstOverlay=false; firstLatch=false; firstG=NaN; firstA=NaN; firstB=NaN; firstTemp=false;
  for j = 1:numel(chunks)
    P = model.baselineTokens + sum(nodes);
    PbeforeDecision = P;
    if ~strcmp(strategy,'official')
      aBefore=st.alphaTenths; bBefore=st.rhoTenths; tempBefore=st.temp;
      [dec, st] = sc_evaluate(st, g, W, O, model, p);
      Tbase = dec.T; Rbase = dec.R; Teff=Tbase; Reff=Rbase; overlay=false;
      if strcmp(strategy,'PTPP')
        if ~latch && P >= p.ptppQOn * Tref && Tbase < Tref
          latch = true;
        end
        if latch
          % On M0 desktop Tprot==Tref>Tbase; max protects the general-route logic.
          Teff = max(Tbase, Tprot);
          overlay = Teff > Tbase;
          Reff = Rbase;
        end
      end
      T=Teff; R=Reff;
    else
      aBefore=NaN; bBefore=NaN; tempBefore=false;
      T = floor(min(W * p.alphaTenths / 1000, W - O - H));
      R = floor((W - O) * p.rhoTenths / 1000);
      Tbase=T; Rbase=R; Teff=T; Reff=R; overlay=false;
    end
    if Teff >= Tref
      highT=highT+Teff/W; highR=highR+Reff; highPoints=highPoints+1;
      highRMin=min(highRMin,Reff); highRMax=max(highRMax,Reff);
    end
    summariesHere=0;
    while P >= Teff
      if isempty(nodes), break; end
      tailLen=0; tailSum=0;
      for k=numel(nodes):-1:1
        if tailSum >= Reff, break; end
        tailSum=tailSum+nodes(k); tailLen=tailLen+1;
      end
      oldCount=numel(nodes)-tailLen;
      if oldCount < 1, truncatedNoRange=truncatedNoRange+1; break; end
      oldSum=sum(nodes(1:oldCount));
      q=min(model.maxSummaryTokens,ceil(model.summaryScale*(model.summaryBaseTokens+model.summaryGamma*oldSum)));
      qFramed=q+model.framingTokens;
      if qFramed >= oldSum, truncatedNoRange=truncatedNoRange+1; break; end
      sInput=P+model.summaryInstructionTokens;
      summaryCarry=local_carry(sInput,model);
      scost=model.summaryWeight*(sInput*summaryCarry+q);
      summaryCost=summaryCost+scost; totalCost=totalCost+scost;
      nodes=[qFramed,nodes(oldCount+1:end)];
      summaries=summaries+1; taskSummaries=taskSummaries+1; summariesHere=summariesHere+1; interrupted=true;
      P=model.baselineTokens+sum(nodes);
    end
    if summariesHere>0 && isnan(firstCall)
      firstCall=j; firstPb=PbeforeDecision; firstPa=P; firstTb=Tbase; firstTe=Teff; firstR=Reff;
      firstOverlay=overlay; firstLatch=latch; firstG=g;
      if ~strcmp(strategy,'official')
        firstA=st.alphaTenths; firstB=st.rhoTenths; firstTemp=st.temp;
      end
    end
    if trackEvents && any(targetTasks==ti)
      if strcmp(strategy,'official')
        aPersist=NaN; bPersist=NaN; tempPersist=false;
      else
        aPersist=st.alphaTenths; bPersist=st.rhoTenths; tempPersist=st.temp;
      end
      ev=struct('taskIndex',ti,'taskCallIndex',j,'gBefore',g,'alphaBefore',aBefore,'rhoBefore',bBefore, ...
        'tempBefore',tempBefore,'Pbefore',PbeforeDecision,'Pafter',P,'Tbase',Tbase,'Rbase',Rbase, ...
        'Teffective',Teff,'Reffective',Reff,'alphaPersistent',aPersist,'rhoPersistent',bPersist, ...
        'tempPersistent',tempPersist,'overlayActive',overlay,'latchAfter',latch,'summariesHere',summariesHere);
      events(end+1)=ev; %#ok<AGROW>
    end
    callCarry=model.carryWeight*local_carry(P,model);
    cost=P*callCarry;
    carryCost=carryCost+cost; totalCost=totalCost+cost;
    calls=calls+1; pressureArea=pressureArea+P;
    nodes(end+1)=chunks(j); %#ok<AGROW>
    g=g+chunks(j);
  end
  if interrupted, interruptedTasks=interruptedTasks+1; end
  taskLog(ti)=struct('taskIndex',ti,'D',tasks(ti).D,'chunks',numel(chunks),'summaries',taskSummaries, ...
    'interrupted',interrupted,'firstSummaryCallIndex',firstCall,'firstSummaryPbefore',firstPb, ...
    'firstSummaryPafter',firstPa,'firstSummaryTbase',firstTb,'firstSummaryTeffective',firstTe, ...
    'firstSummaryR',firstR,'firstSummaryOverlay',firstOverlay,'firstSummaryLatch',firstLatch, ...
    'firstSummaryG',firstG,'firstSummaryAlphaPersist',firstA,'firstSummaryRhoPersist',firstB, ...
    'firstSummaryTempPersist',firstTemp);
  if ~strcmp(strategy,'official')
    % D1 own settlement only. PTPP latch is ephemeral and is never passed here.
    st = sc_settle(st, g, W, O, model, p, numel(chunks), taskSummaries, true);
  end
end
if highPoints>0
  meanHighT=highT/highPoints; meanHighR=highR/highPoints;
else
  meanHighT=NaN; meanHighR=NaN; highRMin=NaN; highRMax=NaN;
end
r=struct('totalCost',totalCost,'carryCost',carryCost,'summaryCost',summaryCost,'summaries',summaries, ...
  'calls',calls,'avgActiveTokens',pressureArea/calls,'meanHighModeThresholdRatio',meanHighT, ...
  'meanHighModeRetention',meanHighR,'highRetentionMin',highRMin,'highRetentionMax',highRMax, ...
  'highModeDecisionPoints',highPoints,'interruptedTasks',interruptedTasks,'tasks',numel(tasks), ...
  'interruptedTaskRatio',interruptedTasks/numel(tasks),'unresolvedNoRange',truncatedNoRange);
end

function f=local_carry(P,model)
share=min(model.cacheShareCap,model.cacheBaseShare+model.cachePressureGain*P/model.W);
f=(1-share)+share*model.cacheReadPrice;
end
