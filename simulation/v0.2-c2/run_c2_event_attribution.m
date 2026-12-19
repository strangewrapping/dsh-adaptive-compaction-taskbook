% V02-A-LOCK-002 L2-04..06: author-side event attribution before any PTPP grid.
% Read-only with respect to strategy: official/D1/F3-057 rerun with instrumentation only.
clear variables;
here=fileparts(mfilename('fullpath'));
addpath(fullfile(here,'..','v0.2','lib')); % frozen M0 task/model helpers
addpath(fullfile(here,'lib'));
outDir=fullfile(here,'results'); if ~exist(outDir,'dir'), mkdir(outDir); end
model=sc_model();
seeds=[733452679,581152331,1544655489,3329710623];
pids={'P01','P02','P03','P04','P05','P06','P07','P08'};
qs=[0.75 0.80 0.84 0.87 0.90 0.92 0.94 0.96 0.98 0.99];
W=model.W; O=model.O; H=model.H; Tref=min(floor(.80*W),W-O-H); Tprot=min(floor(W*700/1000),W-O-H);
strategies={'official','D1','F3-057'};
pOfficial=c2_params('official'); pD1=c2_params('D1'); pF3=c2_params('F3-057');
runRows={}; taskRows={}; eventRows={}; attrTaskRows={};
% per scenario/pid accumulators: rows ordered scenario then pid, columns seeds pooled.
nCell=numel(pids)*2; accum=repmat(struct('d1',0,'off',0,'C',0,'O',0,'A',0,'Aq',zeros(1,numel(qs)),'ratios',[]),nCell,1);
t0=tic; runCount=0;
for si=1:2
  if si==1, scenario='small_mixed'; else, scenario='high_demand'; end
  for pi=1:numel(pids)
    pid=pids{pi}; cellIdx=(si-1)*numel(pids)+pi;
    for seed=seeds
      baseTasks=sc_make_tasks(scenario,140,seed,model);
      [tasks,m]=sc_apply_perturb(baseTasks,model,pid);
      [rOff,logOff]=c2_simulate(tasks,'official',pOfficial,m);
      [rD1,logD1]=c2_simulate(tasks,'D1',pD1,m);
      [rF3,logF3]=c2_simulate(tasks,'F3-057',pF3,m);
      runCount=runCount+3;
      rs={rOff,rD1,rF3}; names=strategies; logs={logOff,logD1,logF3};
      for k=1:3
        r=rs{k};
        runRows{end+1,1}=struct('scenario',scenario,'pid',pid,'seed',seed,'strategy',names{k}, ...
          'totalCost',r.totalCost,'summaries',r.summaries,'calls',r.calls,'avgActiveTokens',r.avgActiveTokens, ...
          'interruptedTasks',r.interruptedTasks,'tasks',r.tasks,'avgInterruptRatio',r.interruptedTaskRatio, ...
          'highPoints',r.highModeDecisionPoints,'minHighRetention',r.highRetentionMin,'maxHighRetention',r.highRetentionMax); %#ok<AGROW>
        lg=logs{k};
        for ti=1:numel(lg)
          rec=lg(ti); rec.scenario=scenario; rec.pid=pid; rec.seed=seed; rec.strategy=names{k};
          taskRows{end+1,1}=rec; %#ok<AGROW>
        end
      end
      d1Int=[logD1.interrupted]; offInt=[logOff.interrupted];
      cIdx=find(d1Int & ~offInt); oIdx=find(~d1Int & offInt);
      accum(cellIdx).d1=accum(cellIdx).d1+sum(d1Int);
      accum(cellIdx).off=accum(cellIdx).off+sum(offInt);
      accum(cellIdx).C=accum(cellIdx).C+numel(cIdx);
      accum(cellIdx).O=accum(cellIdx).O+numel(oIdx);
      % Replay D1 original decision trajectory only for candidate-only tasks.
      if ~isempty(cIdx)
        [~,~,ev]=c2_simulate(tasks,'D1',pD1,m,cIdx);
        for ei=1:numel(ev)
          e=ev(ei); rec=struct('scenario',scenario,'pid',pid,'seed',seed,'taskIndex',e.taskIndex, ...
            'taskCallIndex',e.taskCallIndex,'gBefore',e.gBefore,'alphaBefore',e.alphaBefore,'rhoBefore',e.rhoBefore, ...
            'tempBefore',e.tempBefore,'Pbefore',e.Pbefore,'Pafter',e.Pafter,'Tbase',e.Tbase,'Rbase',e.Rbase, ...
            'alphaPersistent',e.alphaPersistent,'rhoPersistent',e.rhoPersistent,'tempPersistent',e.tempPersistent, ...
            'summariesHere',e.summariesHere); %#ok<AGROW>
          eventRows{end+1,1}=rec; %#ok<AGROW>
        end
        for ci=cIdx
          evt=ev([ev.taskIndex]==ci);
          addrMask=false(1,numel(qs)); earliest=nan(1,numel(qs));
          firstEv=evt(find([evt.summariesHere]>0,1,'first'));
          for qi=1:numel(qs)
            latch=false; firstTrig=NaN;
            for k=1:numel(evt)
              e=evt(k);
              if ~latch && e.Pbefore>=qs(qi)*Tref && e.Tbase<Tref
                latch=true; firstTrig=e.taskCallIndex;
              end
              if e.summariesHere>0
                if latch && e.Pbefore < max(e.Tbase,Tprot)
                  addrMask(qi)=true; earliest(qi)=firstTrig;
                end
                break;
              end
            end
          end
          anyAddr=any(addrMask);
          accum(cellIdx).A=accum(cellIdx).A+double(anyAddr);
          accum(cellIdx).Aq=accum(cellIdx).Aq+double(addrMask);
          ratio=firstEv.Pbefore/Tref;
          accum(cellIdx).ratios(end+1)=ratio;
          rr=struct('scenario',scenario,'pid',pid,'seed',seed,'taskIndex',ci,'D',logD1(ci).D, ...
            'firstSummaryCallIndex',logD1(ci).firstSummaryCallIndex,'firstSummaryG',logD1(ci).firstSummaryG, ...
            'firstSummaryPbefore',logD1(ci).firstSummaryPbefore,'firstSummaryTbase',logD1(ci).firstSummaryTbase, ...
            'firstSummaryR',logD1(ci).firstSummaryR,'pressureRatio',ratio,'anyAddressable',anyAddr, ...
            'firstTriggerMinQ',min(earliest(~isnan(earliest))));
          if isempty(earliest(~isnan(earliest))), rr.firstTriggerMinQ=NaN; end
          for qi=1:numel(qs)
            rr.(sprintf('Aq_%03d',round(qs(qi)*100)))=addrMask(qi); %#ok<AGROW>
          end
          attrTaskRows{end+1,1}=rr; %#ok<AGROW>
        end
      end
      if mod(numel(taskRows),3*140*8)==0
        fprintf('C2_ATTR progress tasksRows=%d elapsed=%.1fs\n',numel(taskRows),toc(t0));
      end
    end
  end
end
% Per-perturb / scenario attribution table.
addrRows={}; H= false(2,numel(pids)); gateField='candidate_only';
for si=1:2
  if si==1, scenario='small_mixed'; else, scenario='high_demand'; end
  for pi=1:numel(pids)
    cellIdx=(si-1)*numel(pids)+pi; a=accum(cellIdx);
    E=a.d1-a.off;
    assert(E==a.C-a.O);
    rec=struct('scenario',scenario,'pid',pids{pi},'d1Interrupted',a.d1,'officialInterrupted',a.off, ...
      'netExcessE',E,'candidateOnlyC',a.C,'officialOnlyO',a.O,'addressableA',a.A, ...
      'A_over_C',a.A/max(1,a.C),'candidateOnlyPressureMedian',local_median(a.ratios)); %#ok<AGROW>
    if isempty(a.ratios), rec.candidateOnlyPressureMedian=NaN; end
    if strcmp(scenario,'high_demand') && E>0, H(si,pi)=true; end
    for qi=1:numel(qs)
      rec.(sprintf('Aq_%03d',round(qs(qi)*100)))=a.Aq(qi); %#ok<AGROW>
    end
    addrRows{end+1,1}=rec; %#ok<AGROW>
    fprintf('ATTR %s %s D1=%d Off=%d E=%d C=%d O=%d A=%d Aq=[%s]\n',scenario,pids{pi},a.d1,a.off,E,a.C,a.O,a.A,num2str(a.Aq));
  end
end
highRows=addrRows(strcmp(cellfun(@(x)x.scenario,addrRows,'UniformOutput',false),'high_demand'));
highA=cellfun(@(x)x.addressableA,highRows); highE=cellfun(@(x)x.netExcessE,highRows);
isH=highE>0;
if ~any(isH)
  falsified=true; reason='No high-demand perturb has D1 net excess >0; H empty.';
else
  falsified=all(highA(isH)==0);
  if falsified, reason='All high-demand official-excess perturb have addressable candidate-only count zero.'; else, reason='At least one high-demand official-excess perturb has addressable candidate-only events.'; end
end
writetable(struct2table([runRows{:}]),fullfile(outDir,'c2_diag_runs.csv'));
writetable(struct2table([taskRows{:}]),fullfile(outDir,'c2_diag_tasks.csv'));
if ~isempty(eventRows), writetable(struct2table([eventRows{:}]),fullfile(outDir,'c2_diag_events_D1_candidate_only.csv')); end
if ~isempty(attrTaskRows), writetable(struct2table([attrTaskRows{:}]),fullfile(outDir,'c2_addressability_tasks.csv')); end
writetable(struct2table([addrRows{:}]),fullfile(outDir,'c2_addressability_by_perturb.csv'));
meta=struct('stage','C2-event-attribution-author-side','lock','V02-A-LOCK-002','matlabVersion',version, ...
  'elapsedSec',toc(t0),'runs',runCount,'taskRows',numel(taskRows),'eventRows',numel(eventRows), ...
  'candidateOnlyTasks',numel(attrTaskRows),'pids',{pids},'qGrid',qs,'Tref',Tref,'Tprot',Tprot, ...
  'H_highDemandPids',{pids(isH)},'H_netExcess',{highE(isH)},'H_addressable',{highA(isH)}, ...
  'mechanismFalsified',falsified,'gateReason',reason);
fid=fopen(fullfile(outDir,'c2_meta.json'),'w'); fwrite(fid,jsonencode(meta,'PrettyPrint',true),'char'); fclose(fid);
fprintf('C2_ATTR_DONE runs=%d tasks=%d events=%d candOnly=%d falsified=%d elapsed=%.3f\n',runCount,numel(taskRows),numel(eventRows),numel(attrTaskRows),falsified,toc(t0));
fprintf('GATE_REASON %s\n',reason);

function m=local_median(x)
if isempty(x), m=NaN; return; end
x=sort(x(:)); n=numel(x);
if mod(n,2)==1, m=x((n+1)/2); else, m=(x(n/2)+x(n/2+1))/2; end
end
