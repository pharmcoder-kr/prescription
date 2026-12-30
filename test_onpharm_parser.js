// renderer.js에서 온팜 파서를 추출해 실제 샘플 파일로 검증하는 테스트 하네스
const fs = require('fs');
const path = require('path');
const iconv = require('iconv-lite');
const moment = require('moment');

const src = fs.readFileSync(path.join(__dirname, 'renderer.js'), 'utf8');

const decodeStart = src.indexOf('function decodeKoreanPrescriptionText(');
const listStart = src.indexOf('function listPrescriptionFilesInPath()');
if (decodeStart < 0 || listStart < 0) throw new Error('slice markers not found');
const headerBlock = src.slice(decodeStart, src.indexOf('// 전역 변수', decodeStart));

const doseStart = src.indexOf('function parseDoseNumber(');
const withoutStart = src.indexOf('function parsePrescriptionFileWithoutEvent(');
if (doseStart < 0 || withoutStart < 0) throw new Error('dose markers not found');
const doseBlock = src.slice(doseStart, withoutStart);

const jvpStart = src.indexOf('/** JVP(|JVPHEAD|');
if (jvpStart < 0) throw new Error('jvp marker not found');
const parserBlock = src.slice(jvpStart, listStart);

function logMessage(msg) { console.log('[log]', msg); }

eval(headerBlock);
eval(doseBlock);
eval(parserBlock);

const sampleDir = 'C:\\Users\\lhjlh\\Downloads\\6_O122900208.txt_261229';
const files = fs.readdirSync(sampleDir).filter((name) => name.toLowerCase().endsWith('.txt')).sort();

let failed = 0;
function assert(cond, msg) {
    if (!cond) {
        console.log('ASSERT FAIL:', msg);
        failed++;
    }
}

assert(files.length === 18, `샘플 18개 (실제 ${files.length})`);

for (const name of files) {
    const filePath = path.join(sampleDir, name);
    const { content, encoding } = decodeKoreanPrescriptionText(fs.readFileSync(filePath));
    const receiptNumber = path.basename(filePath, '.txt');
    assert(encoding === 'cp949' || encoding === 'utf8', `${name} 인코딩 ${encoding}`);
    assert(isOnpharmPrescriptionContent(content), `${name} 온팜 양식 인식`);
    const parsed = parseOnpharmPrescriptionContent(content, filePath, receiptNumber);
    assert(!!parsed, `${name} 파싱 성공`);
    if (!parsed) continue;
    assert(parsed.patient.name && !/^\d{8}$/.test(parsed.patient.name), `${name} 환자명 ${parsed.patient.name}`);
    assert(parsed.patient.receipt_date === '2026-12-29', `${name} 접수일 ${parsed.patient.receipt_date}`);
    assert(parsed.medicines.length > 0, `${name} 약물 ${parsed.medicines.length}건`);
    assert(!!parsed.patient.hospital_name, `${name} 병원명`);
    assert(!!parsed.patient.doctor_name, `${name} 의사명`);
    parsed.medicines.forEach((m) => {
        assert(/^\d{9}$/.test(m.pill_code), `${name} 약품코드 ${m.pill_code}`);
        assert(m.pill_name && !/\bA1\b/.test(m.pill_name), `${name} 약품명 ${m.pill_name}`);
        assert(m.volume > 0 && m.daily >= 1 && m.period >= 1, `${name} 용량 ${m.pill_code} ${m.volume}/${m.daily}/${m.period}`);
    });
}

{
    const filePath = path.join(sampleDir, 'O122900211.txt');
    const { content } = decodeKoreanPrescriptionText(fs.readFileSync(filePath));
    const parsed = parseOnpharmPrescriptionContent(content, filePath, 'O122900211');
    assert(parsed.patient.name === '명지웅', `명지웅 환자명 (실제 ${parsed.patient.name})`);
    assert(parsed.patient.age === 3, `명지웅 나이 (실제 ${parsed.patient.age})`);
    assert(parsed.patient.birth_date === '2023-03-04', `명지웅 생년월일 (실제 ${parsed.patient.birth_date})`);
    assert(parsed.patient.hospital_name === '달팽이이비인후과', `병원명 (실제 ${parsed.patient.hospital_name})`);
    assert(parsed.patient.doctor_name === '김재영', `의사명 (실제 ${parsed.patient.doctor_name})`);
    assert(parsed.medicines.length === 5, `명지웅 약물 5건 (실제 ${parsed.medicines.length})`);

    const actifeed = parsed.medicines.find((m) => m.pill_code === '643900892');
    assert(!!actifeed, '액티피드시럽 존재');
    if (actifeed) {
        assert(actifeed.pill_name.includes('액티피드'), `액티피드 약품명 ${actifeed.pill_name}`);
        assert(actifeed.volume === 2.5 && actifeed.daily === 3 && actifeed.period === 5,
            `액티피드 2.5/3/5 (실제 ${actifeed.volume}/${actifeed.daily}/${actifeed.period})`);
        assert(actifeed.morning === 2.5 && actifeed.lunch === 2.5 && actifeed.dinner === 2.5,
            `액티피드 아침점심저녁 2.5 (실제 ${actifeed.morning}/${actifeed.lunch}/${actifeed.dinner})`);
        assert(actifeed.total === 37.5, `액티피드 총량 37.5 (실제 ${actifeed.total})`);
    }

    const cough = parsed.medicines.find((m) => m.pill_code === '641600110');
    assert(cough && cough.volume === 0.4 && cough.daily === 3 && cough.period === 5,
        `곰실린 0.4/3/5 (실제 ${cough && `${cough.volume}/${cough.daily}/${cough.period}`})`);

    const prebitus = parsed.medicines.find((m) => m.pill_code === '671803514');
    assert(prebitus && prebitus.volume === 2 && prebitus.daily === 2 && prebitus.period === 5,
        `프리비투스 2/2/5 (실제 ${prebitus && `${prebitus.volume}/${prebitus.daily}/${prebitus.period}`})`);
    assert(prebitus && prebitus.morning === 2 && prebitus.lunch === 0 && prebitus.dinner === 2,
        `프리비투스 아침2 점심0 저녁2 (실제 ${prebitus && `${prebitus.morning}/${prebitus.lunch}/${prebitus.dinner}`})`);
}

{
    const dose = parseOnpharmDoseColumns('5  32.5   2.5   2.5   2.5   0     0');
    assert(dose && dose.volume === 2.5 && dose.daily === 3 && dose.period === 5, '용량 5 32.5 → 2.5/3/5');
    assert(dose && dose.meals.morning === 2.5 && dose.meals.lunch === 2.5 && dose.meals.dinner === 2.5, '아침점심저녁 2.5');
}

console.log(failed === 0 ? '\nALL ONPHARM TESTS PASSED' : `\n${failed} FAILURES`);
process.exit(failed === 0 ? 0 : 1);
