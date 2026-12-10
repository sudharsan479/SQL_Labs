export const STARTER_SCHEMA_AND_SEED_SQL = `
CREATE TABLE departments (
  dept_id INTEGER PRIMARY KEY,
  dept_name TEXT NOT NULL UNIQUE,
  location TEXT NOT NULL,
  annual_budget INTEGER NOT NULL
);

CREATE TABLE employees (
  emp_id INTEGER PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  dept_id INTEGER NOT NULL REFERENCES departments(dept_id),
  salary INTEGER NOT NULL,
  hire_date TEXT NOT NULL,
  manager_id INTEGER
);

INSERT INTO departments (dept_id, dept_name, location, annual_budget) VALUES
  (1, 'Engineering', 'San Francisco', 4200000),
  (2, 'Product Design', 'New York', 1450000),
  (3, 'Data & Analytics', 'Seattle', 1950000),
  (4, 'Customer Operations', 'Austin', 1100000),
  (5, 'Finance & Legal', 'Chicago', 980000);

INSERT INTO employees (emp_id, first_name, last_name, email, role, dept_id, salary, hire_date, manager_id) VALUES
  (101, 'Aarav', 'Patel', 'aarav.patel@querylab.dev', 'VP of Engineering', 1, 235000, '2021-03-15', NULL),
  (102, 'Sophia', 'Chen', 'sophia.chen@querylab.dev', 'Staff Backend Engineer', 1, 198000, '2021-07-01', 101),
  (103, 'Marcus', 'Vance', 'marcus.vance@querylab.dev', 'Senior Frontend Engineer', 1, 174000, '2022-01-10', 101),
  (104, 'Elena', 'Rostova', 'elena.rostova@querylab.dev', 'Distributed Systems Engineer', 1, 186000, '2022-05-18', 102),
  (105, 'Liam', 'OConnor', 'liam.oconnor@querylab.dev', 'Platform Engineer', 1, 165000, '2023-02-06', 102),
  (106, 'Nadia', 'Al-Mansoor', 'nadia.almansoor@querylab.dev', 'Security Engineer', 1, 179000, '2023-08-14', 101),
  (107, 'Devon', 'Brooks', 'devon.brooks@querylab.dev', 'Software Engineer', 1, 142000, '2024-04-22', 103),
  (108, 'Priya', 'Nair', 'priya.nair@querylab.dev', 'Head of Product Design', 2, 192000, '2021-06-12', NULL),
  (109, 'Julian', 'Mercer', 'julian.mercer@querylab.dev', 'Principal Product Designer', 2, 168000, '2022-09-05', 108),
  (110, 'Chloe', 'Laurent', 'chloe.laurent@querylab.dev', 'UX Researcher', 2, 138000, '2023-03-20', 108),
  (111, 'Mateo', 'Silva', 'mateo.silva@querylab.dev', 'Design Systems Lead', 2, 156000, '2023-11-01', 109),
  (112, 'Hannah', 'Kim', 'hannah.kim@querylab.dev', 'Director of Analytics', 3, 205000, '2021-09-19', NULL),
  (113, 'Omar', 'Farooq', 'omar.farooq@querylab.dev', 'Senior Data Engineer', 3, 172000, '2022-04-11', 112),
  (114, 'Claire', 'Dubois', 'claire.dubois@querylab.dev', 'Analytics Engineer', 3, 151000, '2022-11-28', 112),
  (115, 'Ethan', 'Wright', 'ethan.wright@querylab.dev', 'Data Scientist', 3, 164000, '2023-06-15', 112),
  (116, 'Maya', 'Lin', 'maya.lin@querylab.dev', 'BI Analyst', 3, 126000, '2024-01-08', 114),
  (117, 'Victor', 'Alvarez', 'victor.alvarez@querylab.dev', 'VP Customer Operations', 4, 185000, '2021-10-04', NULL),
  (118, 'Grace', 'Hopkins', 'grace.hopkins@querylab.dev', 'Enterprise Support Lead', 4, 134000, '2022-08-22', 117),
  (119, 'Noah', 'Bennett', 'noah.bennett@querylab.dev', 'Solutions Specialist', 4, 118000, '2023-04-17', 118),
  (120, 'Zara', 'Mensah', 'zara.mensah@querylab.dev', 'Customer Success Manager', 4, 124000, '2023-09-12', 117),
  (121, 'Lucas', 'Moretti', 'lucas.moretti@querylab.dev', 'Technical Account Manager', 4, 139000, '2024-02-19', 117),
  (122, 'Rachel', 'Goldstein', 'rachel.goldstein@querylab.dev', 'VP Finance & Legal', 5, 210000, '2021-05-03', NULL),
  (123, 'Daniel', 'Cho', 'daniel.cho@querylab.dev', 'Senior Financial Analyst', 5, 146000, '2022-12-05', 122),
  (124, 'Isla', 'MacLeod', 'isla.macleod@querylab.dev', 'Corporate Counsel', 5, 188000, '2023-07-10', 122),
  (125, 'Samir', 'Kapoor', 'samir.kapoor@querylab.dev', 'Payroll & Compliance Lead', 5, 131000, '2024-03-04', 122);
`;

export const DEFAULT_STARTER_SQL = `-- Starter query (Ctrl/Cmd + Enter to run)

SELECT
  d.dept_name AS department,
  d.location,
  COUNT(e.emp_id) AS headcount,
  ROUND(AVG(e.salary), 0) AS avg_salary,
  SUM(e.salary) AS total_payroll
FROM departments d
LEFT JOIN employees e ON d.dept_id = e.dept_id
GROUP BY d.dept_id, d.dept_name, d.location
ORDER BY total_payroll DESC;`;

export interface SqlSnippet {
  id: string;
  label: string;
  sql: string;
}

export const QUICK_SNIPPETS: SqlSnippet[] = [
  {
    id: 'dept-summary',
    label: 'Department Payroll (JOIN + GROUP BY)',
    sql: DEFAULT_STARTER_SQL,
  },
  {
    id: 'salary-ranking',
    label: 'Salary Rank by Department (Window)',
    sql: `SELECT
  e.emp_id,
  e.first_name || ' ' || e.last_name AS full_name,
  d.dept_name,
  e.role,
  e.salary,
  RANK() OVER (PARTITION BY d.dept_id ORDER BY e.salary DESC) AS dept_rank
FROM employees e
JOIN departments d ON e.dept_id = d.dept_id
ORDER BY d.dept_name, dept_rank;`,
  },
  {
    id: 'temp-table',
    label: 'Session Temp Table Example',
    sql: `-- Step 1: Create a temporary table for this browser session
CREATE TEMP TABLE high_earners AS
SELECT emp_id, first_name, last_name, role, salary
FROM employees
WHERE salary >= 175000;

-- Step 2: Query it (also works in separate Run clicks!)
SELECT * FROM high_earners ORDER BY salary DESC;`,
  },
  {
    id: 'managers-null',
    label: 'Leadership & NULL Managers',
    sql: `SELECT
  e.emp_id,
  e.first_name || ' ' || e.last_name AS employee,
  e.role,
  m.first_name || ' ' || m.last_name AS reports_to
FROM employees e
LEFT JOIN employees m ON e.manager_id = m.emp_id
ORDER BY e.manager_id IS NOT NULL, e.salary DESC;`,
  },
];
