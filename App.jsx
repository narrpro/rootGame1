import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged, signInWithCustomToken } from 'firebase/auth';
import { getFirestore, collection, doc, setDoc, getDocs, onSnapshot, addDoc, deleteDoc } from 'firebase/firestore';
import { Trophy, Settings, Play, Download, LogOut } from 'lucide-react';

// ==========================================
// 1. Firebase 초기화 및 설정
// ==========================================
// ★ Netlify 배포 시: 아래의 "YOUR_..." 부분을 선생님의 Firebase 설정값으로 덮어쓰세요!
let firebaseConfig = {
  apiKey: "AIzaSyAuwKmZhfUnsnMnO-OojcHjC_BbkNSur4s",
  authDomain: "gj-rootg1.firebaseapp.com",
  projectId: "gj-rootg1",
  storageBucket: "gj-rootg1.firebasestorage.app",
  messagingSenderId: "158707328569",
  appId: "1:158707328569:web:696c5dcac4a60b71cb0fe8",
  measurementId: "G-YX177KRKCX"
};

// (이 아래 부분은 캔버스 미리보기를 위한 코드이므로 그대로 두시면 됩니다)
if (typeof __firebase_config !== 'undefined') {
  firebaseConfig = JSON.parse(__firebase_config);
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'space-math-game-v3';

// Firestore 경로 설정
const SETTINGS_PATH = `artifacts/${appId}/public/data/settings`;
const LEADERBOARD_PATH = `artifacts/${appId}/public/data/leaderboard`;

// ==========================================
// 2. 메인 App 컴포넌트
// ==========================================
export default function App() {
  const [user, setUser] = useState(null);
  const [screen, setScreen] = useState('login'); // 'login', 'game', 'result', 'admin_login', 'admin'
  const [playerInfo, setPlayerInfo] = useState({ studentId: '', name: '' });
  const [globalTimeLimit, setGlobalTimeLimit] = useState(70);
  const [score, setScore] = useState(0);
  const [retryCount, setRetryCount] = useState(0);
  const [isBypass, setIsBypass] = useState(false);

  // 전역 실시간 리더보드 데이터 상태
  const [globalLeaderboard, setGlobalLeaderboard] = useState([]);

  // Firebase Auth 초기화
  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (error) {
        console.error("인증 실패:", error);
      }
    };
    initAuth();

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
    });
    return () => unsubscribe();
  }, []);

  // [실시간 동기화] 설정(제한시간) 및 리더보드 실시간 리스너
  useEffect(() => {
    if (!user) return;
    
    // 설정 동기화
    const settingsRef = collection(db, ...SETTINGS_PATH.split('/'));
    const unsubSettings = onSnapshot(
      settingsRef,
      (snapshot) => {
        snapshot.docs.forEach((doc) => {
          if (doc.id === 'global') {
            setGlobalTimeLimit(doc.data().timeLimit || 70);
          }
        });
      },
      (error) => console.log("설정 동기화 실패:", error)
    );

    // ★ 리더보드 실시간 동기화 및 메모리 정렬 로직
    const lbRef = collection(db, ...LEADERBOARD_PATH.split('/'));
    const unsubLeaderboard = onSnapshot(
      lbRef,
      (snapshot) => {
        const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        
        // 1. 점수 내림차순, 동일 점수 시 시간 오름차순(먼저 한 사람)
        data.sort((a, b) => {
          if (b.score === a.score) return new Date(a.timestamp) - new Date(b.timestamp);
          return b.score - a.score;
        });

        // 2. 최고점만 남기고 중복 제거 (메모리 상에서만 필터링하여 실시간 UI 반영 속도 향상)
        const uniqueData = [];
        const seenIds = new Set();
        const seenNames = new Set();
        for (const item of data) {
          if (!seenIds.has(item.studentId) && !seenNames.has(item.studentName)) {
            seenIds.add(item.studentId);
            seenNames.add(item.studentName);
            uniqueData.push(item);
          }
        }
        setGlobalLeaderboard(uniqueData);
      },
      (error) => console.error("리더보드 실시간 동기화 에러:", error)
    );

    return () => {
      unsubSettings();
      unsubLeaderboard();
    };
  }, [user]);

  // 로딩 화면
  if (!user) return <LoadingScreen />;

  // 라우팅
  switch (screen) {
    case 'login':
      return <LoginScreen setScreen={setScreen} playerInfo={playerInfo} setPlayerInfo={setPlayerInfo} setRetryCount={setRetryCount} setIsBypass={setIsBypass} />;
    case 'admin_login':
      return <AdminLoginScreen setScreen={setScreen} />;
    case 'admin':
      return <AdminScreen setScreen={setScreen} globalTimeLimit={globalTimeLimit} leaderboard={globalLeaderboard} />;
    case 'game':
      return <GameScreen setScreen={setScreen} timeLimit={globalTimeLimit} setFinalScore={setScore} retryCount={retryCount} />;
    case 'result':
      return <ResultScreen setScreen={setScreen} score={score} playerInfo={playerInfo} setRetryCount={setRetryCount} isBypass={isBypass} leaderboard={globalLeaderboard} />;
    default:
      return <LoginScreen setScreen={setScreen} playerInfo={playerInfo} setPlayerInfo={setPlayerInfo} setRetryCount={setRetryCount} setIsBypass={setIsBypass} />;
  }
}

// ==========================================
// 3. 로딩 컴포넌트
// ==========================================
const LoadingScreen = () => (
  <div className="flex items-center justify-center min-h-screen bg-slate-900 text-cyan-400">
    <div className="animate-spin rounded-full h-16 w-16 border-t-4 border-cyan-400"></div>
  </div>
);

// ==========================================
// 4. 초기 로그인 화면
// ==========================================
const LoginScreen = ({ setScreen, playerInfo, setPlayerInfo, setRetryCount, setIsBypass }) => {
  const [showRankModal, setShowRankModal] = useState(false);
  const [rankPwd, setRankPwd] = useState('');
  const [rankError, setRankError] = useState('');

  const handleStart = () => {
    if (!playerInfo.studentId.trim() || !playerInfo.name.trim()) return;
    setRetryCount(0);
    setIsBypass(false);
    setScreen('game');
  };

  const handleRankLogin = (e) => {
    e.preventDefault();
    if (btoa(rankPwd) === 'ODg4OA==') {
      setIsBypass(true);
      setScreen('result');
    } else {
      setRankError('비밀번호가 일치하지 않습니다.');
      setRankPwd('');
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-indigo-900 via-slate-900 to-black p-4 relative overflow-hidden text-white">
      {/* 배경 CSS (React Inline 스타일로 적용) */}
      <style>{`
        .star-bg {
          background-image: radial-gradient(white, rgba(255,255,255,.2) 2px, transparent 40px),
                            radial-gradient(white, rgba(255,255,255,.15) 1px, transparent 30px),
                            radial-gradient(white, rgba(255,255,255,.1) 2px, transparent 40px);
          background-size: 550px 550px, 350px 350px, 250px 250px;
          background-position: 0 0, 40px 60px, 130px 270px;
          animation: stardust 120s linear infinite;
        }
        @keyframes stardust {
          0% { transform: translateY(0); }
          100% { transform: translateY(-1000px); }
        }
      `}</style>

      <div className="absolute top-10 left-10 w-32 h-32 bg-cyan-500/20 rounded-full blur-3xl"></div>
      <div className="absolute bottom-10 right-10 w-40 h-40 bg-purple-500/20 rounded-full blur-3xl"></div>

      <div className="z-10 w-full max-w-sm bg-white/10 backdrop-blur-md p-8 rounded-2xl border border-white/20 shadow-2xl">
        <h1 className="text-4xl font-bold text-center mb-2 text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-purple-400">
          공주여중 수행평가
        </h1>
        <p className="text-center text-slate-300 mb-4 text-sm font-semibold">중3 - 제곱근의 사칙연산</p>

        <div className="bg-red-500/20 border border-red-500/40 rounded-lg p-3 mb-6 text-xs sm:text-sm text-red-200 text-center leading-relaxed">
          <span className="font-bold">🚨 [게임 방식 안내]</span><br/>
          틀린 답을 클릭하면 감점되므로<br/>아무것이나 막 누르면 감점 점수가 커짐!
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm text-cyan-200 mb-1">학번</label>
            <input
              type="text"
              className="w-full bg-slate-800/50 border border-slate-600 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 transition"
              placeholder="예: 3101"
              value={playerInfo.studentId}
              onChange={(e) => setPlayerInfo({ ...playerInfo, studentId: e.target.value })}
            />
          </div>
          <div>
            <label className="block text-sm text-cyan-200 mb-1">이름</label>
            <input
              type="text"
              className="w-full bg-slate-800/50 border border-slate-600 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 transition"
              placeholder="홍길동"
              value={playerInfo.name}
              onChange={(e) => setPlayerInfo({ ...playerInfo, name: e.target.value })}
            />
          </div>

          <button
            onClick={handleStart}
            disabled={!playerInfo.studentId || !playerInfo.name}
            className="w-full mt-6 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50 text-white font-bold py-3 px-4 rounded-lg shadow-lg transform transition hover:scale-105 active:scale-95 flex items-center justify-center gap-2"
          >
            <Play size={20} /> 미션 시작
          </button>
        </div>
      </div>

      <button
        onClick={() => setShowRankModal(true)}
        className="absolute bottom-4 left-4 text-slate-500 hover:text-cyan-400 transition flex items-center gap-1 text-sm"
      >
        <Trophy size={16} /> 결과/순위 보기
      </button>

      <button
        onClick={() => setScreen('admin_login')}
        className="absolute bottom-4 right-4 text-slate-500 hover:text-cyan-400 transition flex items-center gap-1 text-sm"
      >
        <Settings size={16} /> 관리자
      </button>

      {/* 순위 보기 인증 모달 */}
      {showRankModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-800 p-6 rounded-xl border border-slate-700 w-full max-w-sm">
            <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
              <Trophy size={20} className="text-cyan-400" /> 순위 보기 인증
            </h3>
            <form onSubmit={handleRankLogin} className="space-y-4">
              <div>
                <input
                  type="password"
                  placeholder="관리자 비밀번호"
                  value={rankPwd}
                  onChange={(e) => setRankPwd(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-600 rounded p-2 text-white focus:outline-none focus:border-cyan-500"
                />
                {rankError && <p className="text-red-400 text-xs mt-1">{rankError}</p>}
              </div>
              <div className="flex gap-2">
                <button 
                  type="button"
                  onClick={() => { setShowRankModal(false); setRankPwd(''); setRankError(''); }} 
                  className="flex-1 bg-slate-700 hover:bg-slate-600 py-2 rounded transition"
                >
                  취소
                </button>
                <button 
                  type="submit" 
                  className="flex-1 bg-cyan-600 hover:bg-cyan-500 py-2 rounded transition font-bold"
                >
                  확인
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// 5. 게임 로직 화면
// ==========================================
const GameScreen = ({ setScreen, timeLimit, setFinalScore, retryCount }) => {
  const initialScore = retryCount * -5;
  const [timeLeft, setTimeLeft] = useState(timeLimit);
  const [score, setScore] = useState(initialScore);
  const [, forceRender] = useState({});
  const gameAreaRef = useRef(null);
  
  const gameState = useRef({ 
    isPlaying: true, 
    blocks: [], 
    problem: null, 
    score: initialScore, 
    timeLeft: timeLimit, 
    explosions: [], 
    popTexts: [] 
  });

  const formatRoot = (coef, inner) => {
    if (coef === 0) return '0';
    if (inner === 1) return `${coef}`;
    if (coef === 1) return `√${inner}`;
    if (coef === -1) return `-√${inner}`;
    return `${coef}√${inner}`;
  };

  const generateProblem = (currentTimeLeft) => {
    const isHardMode = currentTimeLeft <= 30;
    const isInsaneMode = currentTimeLeft <= 10;
    
    const types = ['*', 'simplify', 'expand', '/', '*_dec'];
    const type = types[Math.floor(Math.random() * types.length)];
    let question, answerCoef, answerInner, answerStr;
    let isExpand = false;

    if (type === '*') {
      const primes = [2, 3, 5, 7];
      const r1 = primes[Math.floor(Math.random() * (isHardMode ? 4 : 2))]; 
      let r2 = primes[Math.floor(Math.random() * (isHardMode ? 4 : 2))];
      while (r1 === r2) r2 = primes[Math.floor(Math.random() * (isHardMode ? 4 : 2))];
      
      const c1 = isHardMode ? Math.floor(Math.random() * 8) + 4 : Math.floor(Math.random() * 2) + 2; 
      const c2 = isHardMode ? Math.floor(Math.random() * 8) + 4 : Math.floor(Math.random() * 2) + 2;
      question = `${formatRoot(c1, r1)} × ${formatRoot(c2, r2)}`;
      answerCoef = c1 * c2;
      answerInner = r1 * r2;
      answerStr = formatRoot(answerCoef, answerInner);
    } else if (type === 'simplify') {
      const rootOpts = isHardMode ? [2, 3, 5, 6, 7] : [2, 3];
      const root = rootOpts[Math.floor(Math.random() * rootOpts.length)];
      const c = isHardMode ? Math.floor(Math.random() * 6) + 4 : Math.floor(Math.random() * 2) + 2; 
      const sign = (isHardMode && Math.random() > 0.5) ? -1 : 1;
      const innerVal = c * c * root;
      
      question = (sign === -1 ? "-" : "") + `√${innerVal}`;
      answerCoef = sign * c;
      answerInner = root;
      answerStr = formatRoot(answerCoef, answerInner);
    } else if (type === 'expand') {
      isExpand = true;
      const rootOpts = isHardMode ? [2, 3, 5, 6, 7] : [2, 3];
      const root = rootOpts[Math.floor(Math.random() * rootOpts.length)];
      const c = isHardMode ? Math.floor(Math.random() * 6) + 4 : Math.floor(Math.random() * 2) + 2; 
      const sign = (isHardMode && Math.random() > 0.5) ? -1 : 1;
      
      question = formatRoot(sign * c, root);
      const innerVal = c * c * root;
      answerCoef = sign * c;
      answerInner = root;
      answerStr = (sign === -1 ? "-" : "") + `√${innerVal}`;
    } else if (type === '/') {
      const c2 = isHardMode ? Math.floor(Math.random() * 3) + 1 : 1; 
      const ansC = isHardMode ? (Math.floor(Math.random() * 5) + 1) * (Math.random() > 0.5 ? 1 : -1) : Math.floor(Math.random() * 2) + 1; 
      const c1 = ansC * c2;
      
      const inner2Opts = isHardMode ? [2, 3, 5, 7] : [2, 3];
      const inner2 = inner2Opts[Math.floor(Math.random() * inner2Opts.length)];
      const ansInnerOpts = isHardMode ? [1, 2, 3, 5, 6, 10, 15] : [2, 3, 5]; 
      const ansInner = ansInnerOpts[Math.floor(Math.random() * ansInnerOpts.length)];
      const inner1 = ansInner * inner2;
      
      const q1 = formatRoot(c1, inner1);
      const q2 = formatRoot(c2, inner2);
      
      question = Math.random() > 0.5 ? (c1 < 0 ? `(${q1}) ÷ ${q2}` : `${q1} ÷ ${q2}`) : `${q1} / ${q2}`;
      answerCoef = ansC;
      answerInner = ansInner;
      answerStr = formatRoot(answerCoef, answerInner);
    } else {
      const c1 = isHardMode ? Math.floor(Math.random() * 4) + 2 : 2; 
      const c2 = isHardMode ? Math.floor(Math.random() * 4) + 2 : 2;
      const r1 = isHardMode ? [2, 3, 5][Math.floor(Math.random() * 3)] : 2;
      const r2 = isHardMode ? [0.1, 0.2, 0.3][Math.floor(Math.random() * 3)] : 0.1;
      
      question = `${formatRoot(c1, r1)} × ${formatRoot(c2, r2)}`;
      answerCoef = c1 * c2;
      answerInner = parseFloat((r1 * r2).toFixed(1));
      answerStr = formatRoot(answerCoef, answerInner);
    }

    let numOptions = 10;
    if (isInsaneMode) numOptions = 30;
    else if (isHardMode) numOptions = 20;

    const options = [answerStr];
    let attempts = 0;
    
    while (options.length < numOptions && attempts < 300) {
      let varianceRange = isInsaneMode ? 51 : (isHardMode ? 21 : 11);
      let varianceOffset = isInsaneMode ? 25 : (isHardMode ? 10 : 5);
      
      let varCoef = answerCoef + (Math.floor(Math.random() * varianceRange) - varianceOffset); 
      let varInner;
      
      if (type === '*_dec') {
        varInner = parseFloat((answerInner + (Math.floor(Math.random() * 5) - 2) * 0.1).toFixed(1));
        if (varInner <= 0) varInner = 0.1;
      } else {
        varInner = answerInner + (Math.floor(Math.random() * 5) - 2); 
        if (varInner <= 0) varInner = Math.floor(Math.random() * 3) + 1;
      }
      
      if (!isHardMode && answerCoef > 0 && varCoef <= 0) varCoef = Math.floor(Math.random() * 3) + 1;
      if (!isHardMode && answerCoef < 0 && varCoef >= 0) varCoef = -(Math.floor(Math.random() * 3) + 1);
      if (varCoef === 0) varCoef = answerCoef > 0 ? 1 : -1;
      
      let opt;
      if (isExpand) {
        const s = varCoef < 0 ? "-" : "";
        const v = varCoef * varCoef * varInner;
        opt = `${s}√${v}`;
      } else {
        opt = formatRoot(varCoef, varInner);
      }

      if (!options.includes(opt) && opt !== answerStr) {
        options.push(opt);
      }
      attempts++;
    }
    
    let fallback = 1;
    while(options.length < numOptions) {
      let opt1, opt2, opt3;
      if (isExpand) {
        const s = answerCoef < 0 ? "-" : "";
        const absC = Math.abs(answerCoef);
        opt1 = `${s}√${(absC + fallback)**2 * answerInner}`;
        opt2 = `${s}√${Math.max(1, absC - fallback)**2 * answerInner}`;
        opt3 = `${s}√${absC**2 * (answerInner + fallback > 0 ? answerInner + fallback : 1)}`;
      } else if (type === '*_dec') {
        opt1 = formatRoot(answerCoef + fallback, answerInner);
        opt2 = formatRoot(answerCoef - fallback, answerInner);
        opt3 = formatRoot(answerCoef, parseFloat((answerInner + fallback * 0.1).toFixed(1)));
      } else {
        opt1 = formatRoot(answerCoef + fallback, answerInner);
        opt2 = formatRoot(answerCoef - fallback, answerInner);
        opt3 = formatRoot(answerCoef, answerInner + fallback > 0 ? answerInner + fallback : 1);
      }

      if(!options.includes(opt1)) options.push(opt1);
      if(options.length < numOptions && !options.includes(opt2)) options.push(opt2);
      if(options.length < numOptions && !options.includes(opt3)) options.push(opt3);
      fallback++;
    }
    
    options.sort(() => Math.random() - 0.5); 
    return { question, answer: answerStr, options };
  };

  const spawnNewRound = () => {
    const currentTimeLeft = gameState.current.timeLeft;
    const problem = generateProblem(currentTimeLeft);
    
    const isInsaneMode = currentTimeLeft <= 10;
    const isHardMode = currentTimeLeft <= 30;
    
    let fallSpeed = 0.012; 
    let rowGap = 15;
    
    if (isInsaneMode) {
      fallSpeed = 0.025;
      rowGap = 12;
    } else if (isHardMode) {
      fallSpeed = 0.015;
    } else {
      fallSpeed = 0.009;
    }

    const newBlocks = problem.options.map((opt, i) => {
      const col = i % 5; 
      const row = Math.floor(i / 5); 
      
      return {
        id: Math.random().toString(),
        text: opt,
        isCorrect: opt === problem.answer,
        speed: fallSpeed,
        isHit: false,
        left: (col * 20) + 1, 
        y: -15 - (row * rowGap), 
        width: '18%', 
      };
    });

    gameState.current.problem = problem;
    gameState.current.blocks = newBlocks;
  };

  useEffect(() => {
    spawnNewRound();
    let reqId;
    let lastTime = performance.now();

    const gameLoop = (time) => {
      if (!gameState.current.isPlaying) return;
      const dt = time - lastTime;
      lastTime = time;

      let correctMissed = false;
      let activeBlocksCount = 0; 

      gameState.current.blocks.forEach(b => {
        if (!b.isHit) {
          b.y += b.speed * dt;
          if (b.y > 85) {
            b.isHit = 'missed'; 
            gameState.current.explosions.push({
              id: Math.random().toString(),
              left: b.left,
              createdAt: time
            });

            if (b.isCorrect) correctMissed = true; 
          } else {
            activeBlocksCount++;
          }
        }
      });

      gameState.current.explosions = gameState.current.explosions.filter(exp => time - exp.createdAt < 500);
      gameState.current.popTexts = gameState.current.popTexts.filter(pt => time - pt.createdAt < 800);

      if (correctMissed || activeBlocksCount === 0) spawnNewRound(); 
      
      forceRender({});
      reqId = requestAnimationFrame(gameLoop);
    };

    reqId = requestAnimationFrame(gameLoop);
    return () => cancelAnimationFrame(reqId);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        const newTime = prev - 1;
        gameState.current.timeLeft = newTime; 
        if (newTime <= 0) {
          clearInterval(timer);
          gameState.current.isPlaying = false;
          setFinalScore(gameState.current.score);
          setScreen('result');
          return 0;
        }
        return newTime;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [setScreen, setFinalScore]);

  const handleBlockClick = (block) => {
    if (!gameState.current.isPlaying || block.isHit) return;

    if (block.isCorrect) {
      gameState.current.score += 10;
      setScore(gameState.current.score);
      block.isHit = 'correct';

      const praises = ["GREAT!", "PERFECT!", "COOL!", "AWESOME!", "NICE!"];
      const randomPraise = praises[Math.floor(Math.random() * praises.length)];
      gameState.current.popTexts.push({
        id: Math.random().toString(),
        text: randomPraise,
        left: block.left,
        y: block.y,
        createdAt: performance.now()
      });

      forceRender({});
      setTimeout(() => { spawnNewRound(); }, 150);
    } else {
      block.isHit = 'wrong';
      gameState.current.score -= 5;
      setScore(gameState.current.score);
      forceRender({});
    }
  };

  const isHardMode = timeLeft <= 30;

  return (
    <div className="relative w-full h-screen bg-[#0b0c10] overflow-hidden select-none font-sans">
      <style>{`
        .star-bg {
          background-image: radial-gradient(white, rgba(255,255,255,.2) 2px, transparent 40px),
                            radial-gradient(white, rgba(255,255,255,.15) 1px, transparent 30px),
                            radial-gradient(white, rgba(255,255,255,.1) 2px, transparent 40px);
          background-size: 550px 550px, 350px 350px, 250px 250px;
          background-position: 0 0, 40px 60px, 130px 270px;
          animation: stardust 120s linear infinite;
        }
        @keyframes stardust { 0% { transform: translateY(0); } 100% { transform: translateY(-1000px); } }
        
        @keyframes boom {
          0% { transform: scale(0.5); opacity: 1; }
          40% { transform: scale(2); opacity: 1; filter: brightness(1.5); }
          100% { transform: scale(2.5); opacity: 0; }
        }
        .boom-effect { animation: boom 0.5s ease-out forwards; pointer-events: none; }

        @keyframes floatingGreat {
          0% { opacity: 0; transform: scale(0.5) translateY(0) rotate(-10deg); color: #fff; }
          20% { opacity: 1; transform: scale(1.3) translateY(-20px) rotate(5deg); color: #fde047; }
          80% { opacity: 1; transform: scale(1) translateY(-60px) rotate(-5deg); color: #67e8f9; }
          100% { opacity: 0; transform: scale(0.8) translateY(-80px) rotate(0deg); }
        }
        .text-pop { animation: floatingGreat 0.8s ease-out forwards; pointer-events: none; text-shadow: 0px 0px 10px rgba(255, 255, 255, 0.8), 0px 0px 20px rgba(139, 92, 246, 0.8); }

        @keyframes wobble {
          0%, 100% { transform: rotate(-2deg); }
          50% { transform: rotate(2deg); }
        }
        .easy-block { animation: wobble 2s infinite ease-in-out; }
      `}</style>
      <div className="absolute inset-0 star-bg opacity-30"></div>
      
      <div className="absolute top-0 left-0 w-full p-4 flex justify-between items-center z-10 bg-gradient-to-b from-black/80 to-transparent">
        <div className="flex items-center gap-3">
          <div className="text-white flex items-center gap-1 text-xl font-bold">
            <Trophy className="text-yellow-400" size={20} /> {score}
          </div>
          <div className="bg-indigo-900/80 px-2 py-1 rounded-md text-cyan-200 text-xs font-bold border border-cyan-500/50 whitespace-nowrap">
            도전: {retryCount + 1}회차
          </div>
        </div>
        <div className={`text-2xl font-bold ${timeLeft <= 30 ? 'text-red-500 animate-pulse' : 'text-cyan-400'}`}>
          {timeLeft}초 {timeLeft <= 30 && timeLeft > 10 ? '(심화)' : ''}{timeLeft <= 10 ? '(폭우)' : ''}
        </div>
      </div>

      <div className="absolute top-16 bottom-24 left-0 w-full" ref={gameAreaRef}>
        {gameState.current.popTexts.map(pt => (
          <div
            key={pt.id}
            className="absolute text-pop font-extrabold text-2xl md:text-4xl z-40 text-center"
            style={{ left: `${pt.left}%`, top: `${pt.y}%`, width: '18%' }}
          >
            {pt.text}
          </div>
        ))}

        {gameState.current.explosions.map(exp => (
          <div
            key={exp.id}
            className="absolute flex items-center justify-center text-4xl md:text-6xl boom-effect z-30"
            style={{ left: `${exp.left}%`, top: '85%', width: '18%' }}
          >
            💥
          </div>
        ))}

        {gameState.current.blocks.map((block) => {
          if (block.isHit === 'correct' || block.isHit === 'missed') return null;
          
          const animationClass = !isHardMode && block.isHit !== 'wrong' ? 'easy-block' : '';

          return (
            <div
              key={block.id}
              onPointerDown={(e) => { e.preventDefault(); handleBlockClick(block); }}
              className={`absolute flex items-center justify-center cursor-pointer px-0.5 transition-transform ${animationClass}`}
              style={{ left: `${block.left}%`, top: `${block.y}%`, width: block.width }}
            >
              <div className={`
                w-full h-12 md:h-16 rounded-md flex items-center justify-center text-[11px] sm:text-sm md:text-lg font-bold shadow-lg border-2
                ${block.isHit === 'wrong' 
                  ? 'bg-red-500/80 border-red-400 text-white animate-bounce' 
                  : 'bg-indigo-600/90 border-indigo-400 text-white shadow-[0_4px_10px_rgba(129,140,248,0.5)]'} 
              `}>
                {block.text}
              </div>
            </div>
          );
        })}
      </div>

      <div className="absolute bottom-0 left-0 w-full h-24 bg-gradient-to-t from-indigo-900/90 to-blue-900/80 border-t-2 border-cyan-400 flex flex-col items-center justify-center z-20 shadow-[0_-10px_20px_rgba(6,182,212,0.3)]">
        <div className="text-cyan-200 text-xs tracking-widest mb-1">TARGET MISSION</div>
        <div className="bg-black/50 px-8 py-2 rounded-lg border border-cyan-500/50">
          <span className="text-3xl md:text-4xl font-extrabold text-white tracking-wider">
            {gameState.current.problem?.question}
          </span>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 6. 결과 화면 (실시간 리더보드 프롭스 받음)
// ==========================================
const ResultScreen = ({ setScreen, score, playerInfo, setRetryCount, isBypass, leaderboard }) => {
  const [saved, setSaved] = useState(false);
  
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [adminPwd, setAdminPwd] = useState('');
  const [adminMessage, setAdminMessage] = useState('');

  // 점수 저장 (한 번만 실행됨)
  useEffect(() => {
    const saveScore = async () => {
      if (saved || isBypass) return;
      try {
        const lbRef = collection(db, ...LEADERBOARD_PATH.split('/'));
        await addDoc(lbRef, {
          studentId: playerInfo.studentId,
          studentName: playerInfo.name,
          score: score,
          timestamp: new Date().toISOString()
        });
        setSaved(true);
      } catch (e) { console.error("점수 저장 실패:", e); }
    };
    saveScore();
  }, [score, playerInfo, saved, isBypass]);

  const executeAdminExport = async () => {
    if (btoa(adminPwd) === 'ODg4OA==') {
      setAdminMessage("데이터를 정리하고 있습니다...");
      try {
        const lbRef = collection(db, ...LEADERBOARD_PATH.split('/'));
        const snapshot = await getDocs(lbRef);
        const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        data.sort((a, b) => {
          if (b.score === a.score) return new Date(a.timestamp) - new Date(b.timestamp);
          return b.score - a.score;
        });

        const uniqueData = [];
        const seenIds = new Set();
        const seenNames = new Set();

        for (const item of data) {
          if (seenIds.has(item.studentId) || seenNames.has(item.studentName)) {
            await deleteDoc(doc(db, ...LEADERBOARD_PATH.split('/'), item.id));
          } else {
            seenIds.add(item.studentId);
            seenNames.add(item.studentName);
            uniqueData.push(item);
          }
        }

        if (uniqueData.length === 0) {
          setAdminMessage('데이터가 없습니다.'); 
          return;
        }

        const header = "순위,학번,이름,점수,참여일시\n";
        const csvContent = "\uFEFF" + header + uniqueData.map((item, index) => {
          const date = new Date(item.timestamp).toLocaleString('ko-KR');
          return `${index + 1},${item.studentId},${item.studentName},${item.score},"${date}"`;
        }).join("\n");

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `공주여중_수행결과_${new Date().toISOString().slice(0,10)}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        setAdminMessage("다운로드 완료!");
        setTimeout(() => {
          setShowAdminModal(false);
          setAdminPwd('');
          setAdminMessage('');
        }, 2000);

      } catch (e) {
        console.error("다운로드/정리 오류:", e);
        setAdminMessage("다운로드 중 오류가 발생했습니다.");
      }
    } else {
      setAdminMessage("비밀번호가 일치하지 않습니다.");
    }
  };

  const executeAdminDeleteAll = async () => {
    if (btoa(adminPwd) === 'ODg4OA==') {
      setAdminMessage("모든 데이터를 삭제하고 있습니다...");
      try {
        const lbRef = collection(db, ...LEADERBOARD_PATH.split('/'));
        const snapshot = await getDocs(lbRef);
        const deletePromises = snapshot.docs.map(document => 
          deleteDoc(doc(db, ...LEADERBOARD_PATH.split('/'), document.id))
        );
        await Promise.all(deletePromises);
        
        setAdminMessage("모든 데이터가 삭제되었습니다.");
        setTimeout(() => {
          setShowAdminModal(false);
          setAdminPwd('');
          setAdminMessage('');
        }, 2000);
      } catch (e) {
        console.error("데이터 삭제 오류:", e);
        setAdminMessage("삭제 중 오류가 발생했습니다.");
      }
    } else {
      setAdminMessage("비밀번호가 일치하지 않습니다.");
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-slate-900 p-4 text-white">
      <div className="w-full max-w-md bg-slate-800 rounded-2xl p-6 shadow-2xl border border-slate-700">
        <div className="text-center mb-6">
          <h2 className="text-3xl font-bold text-cyan-400 mb-2">{isBypass ? "순위 및 결과" : "미션 완료!"}</h2>
          {!isBypass && (
            <>
              <p className="text-slate-400">최종 점수</p>
              <div className="text-5xl font-extrabold text-yellow-400 mt-2">{score}</div>
            </>
          )}
        </div>

        <div className="bg-slate-900 rounded-xl p-4 mb-6 h-64 overflow-y-auto">
          <h3 className="text-lg font-bold text-slate-300 mb-3 flex items-center gap-2">
            <Trophy size={18} className="text-yellow-500" /> 명예의 전당 (Top 10)
          </h3>
          {leaderboard.length === 0 ? (
            <p className="text-center text-slate-500 py-4">데이터가 없습니다.</p>
          ) : (
            <ul className="space-y-2">
              {leaderboard.slice(0, 10).map((item, idx) => (
                <li key={item.id} className={`flex justify-between items-center p-2 rounded ${item.studentId === playerInfo.studentId && item.score === score && !isBypass ? 'bg-indigo-600/50 border border-indigo-400' : 'bg-slate-800'}`}>
                  <div className="flex items-center gap-3">
                    <span className={`font-bold w-5 ${idx < 3 ? 'text-yellow-400' : 'text-slate-400'}`}>{idx + 1}</span>
                    <span className="text-sm">{item.studentId} {item.studentName}</span>
                  </div>
                  <span className="font-bold text-cyan-300">{item.score}점</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <button
            onClick={() => {
              setRetryCount(prev => prev + 1);
              setScreen('game');
            }}
            className="w-full bg-cyan-600 hover:bg-cyan-500 text-white font-bold py-3 rounded-lg transition text-sm sm:text-base flex flex-col items-center justify-center leading-tight"
          >
            <span>{!isBypass ? "다시하기" : "재도전"}</span>
            <span className="text-xs font-normal text-cyan-200 mt-1">(-5점 감점)</span>
          </button>
          
          <button
            onClick={() => setShowAdminModal(true)}
            className="w-full bg-slate-800 hover:bg-slate-700 text-cyan-400 px-4 py-3 rounded-lg transition flex items-center justify-center gap-2 border border-slate-700 mt-2"
          >
            <Download size={20} /> 관리자 메뉴
          </button>
        </div>
      </div>

      <button
        onClick={() => {
          setRetryCount(0);
          setScreen('login');
        }}
        className="mt-4 text-slate-500 hover:text-cyan-400 transition text-sm"
      >
        로그인 화면으로 이동
      </button>

      {showAdminModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-slate-800 p-6 rounded-xl border border-slate-700 w-full max-w-sm">
            <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
              <Settings size={20} className="text-cyan-400" /> 관리자 메뉴
            </h3>
            <p className="text-sm text-slate-400 mb-4">비밀번호를 입력하고 작업을 선택하세요.</p>
            <input
              type="password"
              placeholder="관리자 비밀번호"
              value={adminPwd}
              onChange={(e) => setAdminPwd(e.target.value)}
              className="w-full bg-slate-900 border border-slate-600 rounded p-2 text-white mb-2 focus:outline-none focus:border-cyan-500"
            />
            {adminMessage && <p className={`text-sm mb-4 ${adminMessage.includes('완료') || adminMessage.includes('삭제되었습니다') ? 'text-green-400' : 'text-red-400'}`}>{adminMessage}</p>}
            
            <div className="flex flex-col gap-2 mt-4">
              <div className="flex gap-2">
                <button 
                  onClick={executeAdminExport} 
                  className="flex-1 bg-green-600 hover:bg-green-500 py-2 rounded transition font-bold text-sm"
                >
                  엑셀 출력
                </button>
                <button 
                  onClick={executeAdminDeleteAll} 
                  className="flex-1 bg-red-600 hover:bg-red-500 py-2 rounded transition font-bold text-sm"
                >
                  데이터 삭제
                </button>
              </div>
              <button 
                onClick={() => { setShowAdminModal(false); setAdminPwd(''); setAdminMessage(''); }} 
                className="w-full bg-slate-700 hover:bg-slate-600 py-2 rounded transition text-sm mt-1"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// 7. 관리자 로그인
// ==========================================
const AdminLoginScreen = ({ setScreen }) => {
  const [pwd, setPwd] = useState('');
  const [error, setError] = useState(false);

  const handleLogin = (e) => {
    e.preventDefault();
    if (btoa(pwd) === 'ODg4OA==') { 
      setScreen('admin');
    } else {
      setError(true);
      setPwd('');
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-slate-900 p-4">
      <div className="w-full max-w-xs bg-slate-800 p-6 rounded-xl border border-slate-700">
        <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
          <Settings size={20} /> 관리자 접속
        </h2>
        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <input
              type="password"
              placeholder="관리자 비밀번호"
              value={pwd}
              onChange={(e) => setPwd(e.target.value)}
              className="w-full bg-slate-900 border border-slate-600 rounded p-2 text-white focus:outline-none focus:border-cyan-500"
            />
            {error && <p className="text-red-400 text-xs mt-1">비밀번호가 일치하지 않습니다.</p>}
          </div>
          <button type="submit" className="w-full bg-slate-600 hover:bg-slate-500 text-white py-2 rounded transition">
            접속
          </button>
        </form>
        <button onClick={() => setScreen('login')} className="w-full mt-2 text-slate-400 hover:text-white text-sm py-2">
          돌아가기
        </button>
      </div>
    </div>
  );
};

// ==========================================
// 8. 관리자 대시보드 (실시간 리더보드 프롭스 받음)
// ==========================================
const AdminScreen = ({ setScreen, globalTimeLimit, leaderboard }) => {
  const [timeSetting, setTimeSetting] = useState(globalTimeLimit);
  const [isSaving, setIsSaving] = useState(false);

  const handleSaveSettings = async () => {
    setIsSaving(true);
    try {
      const settingsRef = doc(db, ...SETTINGS_PATH.split('/'), 'global');
      await setDoc(settingsRef, { timeLimit: Number(timeSetting) }, { merge: true });
      alert('설정이 저장되었습니다.');
    } catch (e) {
      console.error(e);
      alert('저장 실패 (Firebase 권한 및 설정을 확인하세요)');
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportExcel = () => {
    if (leaderboard.length === 0) {
      alert('데이터가 없습니다.'); return;
    }
    const header = "순위,학번,이름,점수,참여일시\n";
    const csvContent = "\uFEFF" + header + leaderboard.map((item, index) => {
      const date = new Date(item.timestamp).toLocaleString('ko-KR');
      return `${index + 1},${item.studentId},${item.studentName},${item.score},"${date}"`;
    }).join("\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `공주여중_최종결과_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="min-h-screen bg-slate-900 p-4 md:p-8 text-white">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex justify-between items-center bg-slate-800 p-4 rounded-xl border border-slate-700">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Settings className="text-cyan-400" /> 관리자 대시보드
          </h1>
          <button onClick={() => setScreen('login')} className="flex items-center gap-1 text-slate-400 hover:text-white bg-slate-700 px-3 py-1 rounded">
            <LogOut size={16} /> 나가기
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-slate-800 p-6 rounded-xl border border-slate-700 h-fit">
            <h2 className="text-lg font-bold mb-4 border-b border-slate-700 pb-2">게임 설정</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm text-slate-400 mb-2">제한 시간 (초)</label>
                <select
                  value={timeSetting}
                  onChange={(e) => setTimeSetting(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-600 rounded p-2 text-white"
                >
                  <option value={50}>50초 (매우 빠름)</option>
                  <option value={70}>70초 (기본/권장)</option>
                  <option value={90}>90초 (조금 김)</option>
                  <option value={120}>120초 (여유로움)</option>
                </select>
              </div>
              <button
                onClick={handleSaveSettings} disabled={isSaving}
                className="w-full bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-600 text-white py-2 rounded transition"
              >
                {isSaving ? '저장 중...' : '설정 저장'}
              </button>
            </div>
          </div>

          <div className="bg-slate-800 p-6 rounded-xl border border-slate-700 md:col-span-2">
            <div className="flex justify-between items-center mb-4 border-b border-slate-700 pb-2">
              <h2 className="text-lg font-bold">참여 현황 및 전체 순위 (실시간 동기화)</h2>
              <button onClick={handleExportExcel} className="flex items-center gap-2 bg-green-600 hover:bg-green-500 text-white px-3 py-1.5 rounded text-sm transition">
                <Download size={16} /> 엑셀 다운로드 (CSV)
              </button>
            </div>
            
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-slate-400 bg-slate-900/50">
                  <tr>
                    <th className="p-3 rounded-tl-lg">순위</th>
                    <th className="p-3">학번</th>
                    <th className="p-3">이름</th>
                    <th className="p-3">점수</th>
                    <th className="p-3 rounded-tr-lg">시간</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.length === 0 ? (
                    <tr><td colSpan="5" className="text-center p-4 text-slate-500">데이터가 없습니다.</td></tr>
                  ) : (
                    leaderboard.map((item, idx) => (
                      <tr key={item.id} className="border-b border-slate-700/50 hover:bg-slate-700/30">
                        <td className="p-3 font-medium">{idx + 1}</td>
                        <td className="p-3">{item.studentId}</td>
                        <td className="p-3">{item.studentName}</td>
                        <td className="p-3 text-cyan-300 font-bold">{item.score}</td>
                        <td className="p-3 text-slate-400 text-xs">{new Date(item.timestamp).toLocaleString('ko-KR')}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};